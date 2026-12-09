/**
 * End-to-end encryption for Square chats (DMs, groups, Saved Messages).
 *
 * Signal Protocol (X3DH + Double Ratchet) via the TypeScript port, one identity
 * per device. Groups use pairwise fan-out: every message is encrypted
 * separately for each device of each member (and the sender's other devices),
 * so the server only ever stores per-device envelopes it cannot read.
 *
 * The plaintext of every message is kept on the phone (sealed, see vault.ts)
 * once decrypted — a Signal message can only be decrypted once.
 *
 * NOTE: this implementation must be independently audited before launch
 * (see docs/legal/encryption.md and the release checklist).
 */
import "./polyfill";
import {
  FingerprintGenerator, KeyHelper, SessionBuilder, SessionCipher, SignalProtocolAddress, setWebCrypto, type DeviceType,
} from "@privacyresearch/libsignal-protocol-typescript";
import { Platform } from "react-native";
import { getRandomBytes } from "expo-crypto";
import { supabase } from "../../../lib/supabase";
import { AppError, fromSupabase } from "../../../lib/errors";
import { yieldToUi } from "../../../lib/with-timeout";
import { binaryToBytes, bytesToBinary, fromBase64, toArrayBuffer, toBase64, utf8Decode, utf8Encode } from "./bytes";
import { randomFill } from "./polyfill";
import { DeviceStore, forgetIdentity, readIdentity, writeIdentity, type LocalIdentity } from "./signal-store";
import { wipeVault } from "./vault";

type MsrCrypto = { subtle: unknown; initPrng?: (entropy: number[]) => void };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const msr = require("@privacyresearch/libsignal-protocol-typescript/lib/msrcrypto") as MsrCrypto;
msr.initPrng?.(Array.from(getRandomBytes(48)));
setWebCrypto({ subtle: msr.subtle, getRandomValues: randomFill } as unknown as Crypto);

export type Envelope = { u: string; d: number; t: number; b: string };
export type DeviceInfo = { user_id: string; device_id: number; identity_key: string };
type Bundle = {
  user_id: string; device_id: number; registration_id: number; identity_key: string;
  signed_prekey: { id: number; key: string; signature: string }; prekey: { id: number; key: string } | null;
};

const PREKEY_BATCH = 100;
const PREKEY_LOW = 30;
const SIGNED_ROTATE_MS = 7 * 24 * 60 * 60 * 1000;

let current: { userId: string; store: DeviceStore; approved: boolean } | null = null;
let starting: Promise<{ store: DeviceStore; approved: boolean }> | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** One crypto operation at a time: sessions are shared state. */
function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => undefined).then(job);
  queue = next;
  return next;
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await supabase().rpc(name, args);
  if (error) throw fromSupabase(error, name, status);
  return data as T;
}

function deviceName(): string {
  return Platform.OS === "ios" ? "iPhone" : Platform.OS === "android" ? "Android phone" : "Device";
}

async function newPreKeys(store: DeviceStore, count: number): Promise<{ id: number; key: string }[]> {
  const doc = store.state();
  const out: { id: number; key: string }[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = doc.nextPreKeyId;
    doc.nextPreKeyId = (doc.nextPreKeyId % 16_000_000) + 1;
    // Each key is pure-JS curve25519 work: let taps, typing and back through between keys.
    await yieldToUi();
    const pre = await KeyHelper.generatePreKey(id);
    await store.storePreKey(id, pre.keyPair);
    out.push({ id, key: toBase64(pre.keyPair.pubKey) });
  }
  return out;
}

async function newSignedPreKey(store: DeviceStore): Promise<{ id: number; key: string; signature: string }> {
  const doc = store.state();
  const id = (doc.signedPreKeyId % 16_000_000) + 1;
  await yieldToUi();
  const signed = await KeyHelper.generateSignedPreKey(await store.getIdentityKeyPair(), id);
  await store.storeSignedPreKey(id, signed.keyPair);
  // Old signed prekeys stay for in-flight first messages; keep the last three.
  for (const key of Object.keys(doc.signed).map(Number).filter((k) => k <= id - 3)) await store.removeSignedPreKey(key);
  doc.signedPreKeyId = id;
  doc.signedAt = Date.now();
  return { id, key: toBase64(signed.keyPair.pubKey), signature: toBase64(signed.signature) };
}

async function register(store: DeviceStore, identity: LocalIdentity, prekeys: { id: number; key: string }[], signed: { id: number; key: string; signature: string }): Promise<boolean> {
  const result = await rpc<{ approved: boolean }>("e2ee_device_register", {
    p_device_id: identity.deviceId, p_registration_id: identity.registrationId, p_identity_key: identity.pub,
    p_signed_prekey_id: signed.id, p_signed_prekey: signed.key, p_signature: signed.signature, p_name: deviceName(), p_prekeys: prekeys,
  });
  await store.save();
  return Boolean(result?.approved);
}

async function createIdentity(userId: string): Promise<{ store: DeviceStore; approved: boolean }> {
  // Keys of another account on this phone: its sealed chats go with them.
  const previous = await readIdentity();
  await forgetIdentity();
  if (previous && previous.userId !== userId) await wipeVault();
  await yieldToUi();
  const keys = await KeyHelper.generateIdentityKeyPair();
  const random = new Uint32Array(1);
  randomFill(random);
  const identity: LocalIdentity = {
    userId, deviceId: (random[0] % 2_147_483_000) + 1, registrationId: KeyHelper.generateRegistrationId(),
    pub: toBase64(keys.pubKey), priv: toBase64(keys.privKey),
  };
  await writeIdentity(identity);
  const store = new DeviceStore(identity);
  await store.load();
  const signed = await newSignedPreKey(store);
  const prekeys = await newPreKeys(store, PREKEY_BATCH);
  const approved = await register(store, identity, prekeys, signed);
  return { store, approved };
}

/**
 * Makes sure this phone has keys registered for the signed-in member.
 * `approved` is false while a new device waits for one of the member's other
 * phones to approve it (Me → Privacy → Devices).
 */
export function ensureDevice(userId: string): Promise<{ store: DeviceStore; approved: boolean }> {
  if (current && current.userId === userId && current.approved) return Promise.resolve(current);
  return serial(() => ensureDeviceInner(userId));
}

/** Pending device approvals for this account (shown on approved phones). */
export async function deviceStatus(userId: string): Promise<{ approved: boolean; pending: { device_id: number; name: string | null; identity_key: string; created_at: string }[]; backup: boolean; deviceId: number }> {
  const { store, approved } = await ensureDevice(userId);
  const status = await rpc<{ pending?: { device_id: number; name: string | null; identity_key: string; created_at: string }[]; backup?: boolean; approved: boolean }>("e2ee_status", { p_device_id: store.deviceId });
  if (status.approved && current && !current.approved) current.approved = true;
  return { approved: approved || status.approved, pending: status.pending ?? [], backup: Boolean(status.backup), deviceId: store.deviceId };
}

function ensureDeviceInner(userId: string): Promise<{ store: DeviceStore; approved: boolean }> {
  if (current && current.userId === userId && current.approved) return Promise.resolve(current);
  if (starting) return starting;
  starting = (async () => {
    const identity = await readIdentity();
    let result: { store: DeviceStore; approved: boolean };
    if (!identity || identity.userId !== userId) {
      result = await createIdentity(userId);
    } else {
      let store: DeviceStore;
      if (current && current.userId === userId && current.store.deviceId === identity.deviceId) {
        store = current.store;
      } else {
        store = new DeviceStore(identity);
        await store.load();
      }
      const status = await rpc<{ registered: boolean; approved: boolean; revoked: boolean; identity_key: string | null; prekeys: number }>("e2ee_status", { p_device_id: identity.deviceId });
      if (status.revoked || (status.registered && status.identity_key !== identity.pub)) {
        result = await createIdentity(userId);
      } else if (!status.registered) {
        result = { store, approved: await register(store, identity, await newPreKeys(store, PREKEY_BATCH), await newSignedPreKey(store)) };
      } else {
        if (status.prekeys < PREKEY_LOW) {
          await rpc("e2ee_prekeys_add", { p_device_id: identity.deviceId, p_prekeys: await newPreKeys(store, PREKEY_BATCH) });
          await store.save();
        }
        if (Date.now() - store.state().signedAt > SIGNED_ROTATE_MS) {
          await register(store, identity, [], await newSignedPreKey(store));
        }
        result = { store, approved: status.approved };
      }
    }
    current = { userId, ...result };
    return result;
  })().finally(() => { starting = null; });
  return starting;
}

export type MyDevice = { device_id: number; name: string | null; identity_key: string; approved: boolean; last_seen_at: string | null; created_at: string };

/** Every active device on this account, for Me → Privacy → Devices. */
export async function myDevices(): Promise<MyDevice[]> {
  return (await rpc<MyDevice[]>("e2ee_devices_mine", {})) ?? [];
}

export function currentDeviceId(): number | null {
  return current?.store.deviceId ?? null;
}

export async function cachedDeviceId(): Promise<number | null> {
  return current?.store.deviceId ?? (await readIdentity())?.deviceId ?? null;
}

/** Encrypt one plaintext for every approved device of these members (and my other devices). */
/**
 * Seal `plaintext` for every device of these members (and my other devices).
 * `only`: just these devices (re-sending a message to a phone that was set up
 * after it was sent — see resend.ts).
 */
export function encryptFor(userId: string, memberIds: string[], plaintext: unknown, only?: { u: string; d: number }[]): Promise<Envelope[]> {
  return serial(async () => {
    const { store, approved } = await ensureDeviceInner(userId);
    if (!approved) throw new AppError("forbidden", "e2ee", { code: "device_pending", serverMessage: "Approve this phone from one of your other devices first (Me → Privacy → Devices)." });
    const wanted = only ? new Set(only.map((t) => `${t.u}.${t.d}`)) : null;
    const users = [...new Set(only ? only.map((t) => t.u) : [...memberIds, userId])];
    const devices = (await rpc<DeviceInfo[]>("e2ee_devices_of", { p_users: users })) ?? [];
    const targets = devices.filter((d) => !(d.user_id === userId && d.device_id === store.deviceId) && (!wanted || wanted.has(`${d.user_id}.${d.device_id}`)));
    const missing: { u: string; d: number }[] = [];
    for (const device of targets) {
      const address = `${device.user_id}.${device.device_id}`;
      const known = store.identityOf(device.user_id, device.device_id);
      // A reinstalled device has a new identity: its old session is useless.
      if (known && known !== device.identity_key) store.dropSession(address);
      if (!store.hasSession(address)) missing.push({ u: device.user_id, d: device.device_id });
    }
    for (let i = 0; i < missing.length; i += 300) {
      const bundles = (await rpc<Bundle[]>("e2ee_bundles", { p_targets: missing.slice(i, i + 300) })) ?? [];
      for (const bundle of bundles) {
        const device: DeviceType = {
          registrationId: bundle.registration_id,
          identityKey: toArrayBuffer(fromBase64(bundle.identity_key)),
          signedPreKey: { keyId: bundle.signed_prekey.id, publicKey: toArrayBuffer(fromBase64(bundle.signed_prekey.key)), signature: toArrayBuffer(fromBase64(bundle.signed_prekey.signature)) },
          ...(bundle.prekey ? { preKey: { keyId: bundle.prekey.id, publicKey: toArrayBuffer(fromBase64(bundle.prekey.key)) } } : {}),
        };
        await yieldToUi();
        try {
          await new SessionBuilder(store, new SignalProtocolAddress(bundle.user_id, bundle.device_id)).processPreKey(device);
        } catch {
          // A bundle with a bad signature is skipped; that device simply gets nothing.
        }
      }
    }
    const bytes = toArrayBuffer(utf8Encode(JSON.stringify(plaintext)));
    const envelopes: Envelope[] = [];
    for (const device of targets) {
      const address = new SignalProtocolAddress(device.user_id, device.device_id);
      if (!store.hasSession(address.toString())) continue;
      await yieldToUi();
      const sealed = await new SessionCipher(store, address).encrypt(bytes);
      if (!sealed.body) continue;
      envelopes.push({ u: device.user_id, d: device.device_id, t: sealed.type, b: toBase64(binaryToBytes(sealed.body)) });
    }
    await store.save();
    return envelopes;
  });
}

/** Decrypt an envelope addressed to this device. Throws when it cannot be read. */
export function decryptEnvelope(userId: string, senderId: string, senderDevice: number, envelope: { type: number; body: string }): Promise<unknown> {
  return serial(async () => {
    const { store } = await ensureDeviceInner(userId);
    await yieldToUi();
    const cipher = new SessionCipher(store, new SignalProtocolAddress(senderId, senderDevice));
    const binary = bytesToBinary(fromBase64(envelope.body));
    const plain = envelope.type === 3 ? await cipher.decryptPreKeyWhisperMessage(binary, "binary") : await cipher.decryptWhisperMessage(binary, "binary");
    await store.save();
    return JSON.parse(utf8Decode(plain)) as unknown;
  });
}

/** 60-digit safety number (12 groups of 5) for comparing with a contact in person or by QR. */
export async function safetyNumber(userId: string, peerId: string): Promise<{ digits: string; qr: string; changedAt: number | null } | null> {
  const { store } = await ensureDevice(userId);
  const devices = (await rpc<DeviceInfo[]>("e2ee_devices_of", { p_users: [userId, peerId] })) ?? [];
  // Every approved device of both people counts, so both phones compute the same
  // number and it changes whenever either side adds or reinstalls a device.
  const keysOf = (uid: string) => devices.filter((d) => d.user_id === uid).map((d) => d.identity_key).sort();
  const peerKeys = keysOf(peerId);
  if (!peerKeys.length) return null;
  const myKeys = keysOf(userId).length ? keysOf(userId) : [store.identityPublic];
  const combine = (keys: string[]) => toArrayBuffer(utf8Encode(keys.join("|")));
  const digits = await new FingerprintGenerator(5200).createFor(userId, combine(myKeys), peerId, combine(peerKeys));
  return { digits, qr: `epelawa-safety:1:${digits}`, changedAt: store.changedAt(peerId) };
}

/** Approve or remove another device of this account (only from an approved phone). */
export async function decideDevice(userId: string, deviceId: number, approve: boolean): Promise<void> {
  const { store, approved } = await ensureDevice(userId);
  if (!approved) throw new AppError("forbidden", "e2ee", { code: "device_pending", serverMessage: "Only an approved phone can do this." });
  await rpc("e2ee_device_decide", { p_my_device: store.deviceId, p_device_id: deviceId, p_approve: approve });
}

export function acknowledgeSafetyChange(peerId: string): void {
  if (!current) return;
  current.store.acknowledgeChange(peerId);
  void current.store.save();
}

export function identityChangedAt(peerId: string): number | null {
  return current?.store.changedAt(peerId) ?? null;
}

/**
 * Normal sign-out: this phone stays registered (and approved) for the member,
 * and its keys stay sealed on the phone, so signing back in is the same device
 * again: no new phone, no waiting. Only the copy held in memory is dropped.
 */
export function parkDevice(): void {
  current = null;
  starting = null;
}

/**
 * Account deletion, or another account on this phone: remove its keys from the
 * directory (when the session still allows it) and wipe every local secret.
 */
export async function retireDevice(options: { server?: boolean } = {}): Promise<void> {
  const identity = await readIdentity();
  if (identity && options.server !== false) await supabase().rpc("e2ee_device_retire", { p_device_id: identity.deviceId }).then(() => undefined, () => undefined);
  current = null;
  await forgetIdentity();
  await wipeVault();
}

export { toBase64, fromBase64 };
