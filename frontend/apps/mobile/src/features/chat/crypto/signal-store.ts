/**
 * The Signal Protocol store for this device.
 *
 * - Identity key pair and registration id: SecureStore (Keychain / Keystore).
 * - Prekeys, signed prekeys, sessions and the identities of contacts: one sealed
 *   document (see vault.ts), held in memory while the app runs and saved after
 *   every change before a message is reported as sent or read.
 * - Contact identities are trust-on-first-use; a changed identity is accepted
 *   (so messages keep flowing) but recorded, and the chat shows "security code
 *   changed" until the member compares safety numbers again.
 */
import * as SecureStore from "expo-secure-store";
import type { Direction, KeyPairType, SessionRecordType, StorageType } from "@privacyresearch/libsignal-protocol-typescript";
import { equalBytes, fromBase64, toArrayBuffer, toBase64 } from "./bytes";
import { readSealed, removeSealed, writeSealed } from "./vault";

const IDENTITY_KEY = "epelawa.e2ee.identity.v1";
const DOC = "signal-store.v1";

export type LocalIdentity = { deviceId: number; registrationId: number; pub: string; priv: string; userId: string };
type KeyPairJson = { pub: string; priv: string };
type StoreDoc = {
  prekeys: Record<string, KeyPairJson>;
  signed: Record<string, KeyPairJson>;
  sessions: Record<string, string>;
  identities: Record<string, string>;
  changed: Record<string, number>;
  nextPreKeyId: number;
  signedPreKeyId: number;
  signedAt: number;
};

const EMPTY: StoreDoc = { prekeys: {}, signed: {}, sessions: {}, identities: {}, changed: {}, nextPreKeyId: 1, signedPreKeyId: 0, signedAt: 0 };

const pair = (json: KeyPairJson): KeyPairType => ({ pubKey: toArrayBuffer(fromBase64(json.pub)), privKey: toArrayBuffer(fromBase64(json.priv)) });
const json = (keys: KeyPairType): KeyPairJson => ({ pub: toBase64(keys.pubKey), priv: toBase64(keys.privKey) });
/** "user-uuid.device" → "user-uuid" */
const nameOf = (address: string): string => address.replace(/\.\d+$/, "");

export async function readIdentity(): Promise<LocalIdentity | null> {
  const raw = await SecureStore.getItemAsync(IDENTITY_KEY).catch(() => null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LocalIdentity;
    return parsed.deviceId && parsed.pub && parsed.priv ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeIdentity(identity: LocalIdentity): Promise<void> {
  await SecureStore.setItemAsync(IDENTITY_KEY, JSON.stringify(identity), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
}

export async function forgetIdentity(): Promise<void> {
  await SecureStore.deleteItemAsync(IDENTITY_KEY).catch(() => undefined);
  removeSealed(DOC);
}

export class DeviceStore implements StorageType {
  private doc: StoreDoc = EMPTY;
  private loaded: Promise<void> | null = null;

  constructor(private identity: LocalIdentity) {}

  get deviceId(): number { return this.identity.deviceId; }
  get userId(): string { return this.identity.userId; }
  get identityPublic(): string { return this.identity.pub; }

  load(): Promise<void> {
    if (!this.loaded) {
      this.loaded = readSealed<StoreDoc>(DOC, EMPTY).then(
        (doc) => { this.doc = { ...EMPTY, ...doc }; },
        // Couldn't read the keys right now: try again next time, never continue with an empty store.
        (error: unknown) => { this.loaded = null; throw error; },
      );
    }
    return this.loaded;
  }

  save(): Promise<void> {
    return writeSealed(DOC, this.doc);
  }

  state(): StoreDoc {
    return this.doc;
  }

  async getIdentityKeyPair(): Promise<KeyPairType> {
    return pair({ pub: this.identity.pub, priv: this.identity.priv });
  }

  async getLocalRegistrationId(): Promise<number> {
    return this.identity.registrationId;
  }

  async isTrustedIdentity(_identifier: string, _identityKey: ArrayBuffer, _direction: Direction): Promise<boolean> {
    // Trust on first use; changes are recorded by saveIdentity and shown in the chat.
    return true;
  }

  async saveIdentity(encodedAddress: string, publicKey: ArrayBuffer): Promise<boolean> {
    const name = nameOf(encodedAddress);
    const known = this.doc.identities[encodedAddress];
    const next = toBase64(publicKey);
    this.doc.identities[encodedAddress] = next;
    const changed = Boolean(known && !equalBytes(fromBase64(known), new Uint8Array(publicKey)));
    if (changed) this.doc.changed[name] = Date.now();
    return changed;
  }

  identityOf(userId: string, deviceId: number): string | null {
    return this.doc.identities[`${userId}.${deviceId}`] ?? null;
  }

  identitiesOf(userId: string): string[] {
    return Object.entries(this.doc.identities).filter(([address]) => nameOf(address) === userId).map(([, key]) => key);
  }

  changedAt(userId: string): number | null {
    return this.doc.changed[userId] ?? null;
  }

  acknowledgeChange(userId: string): void {
    delete this.doc.changed[userId];
  }

  async loadPreKey(keyId: string | number): Promise<KeyPairType | undefined> {
    const found = this.doc.prekeys[String(keyId)];
    return found ? pair(found) : undefined;
  }

  async storePreKey(keyId: string | number, keyPair: KeyPairType): Promise<void> {
    this.doc.prekeys[String(keyId)] = json(keyPair);
  }

  async removePreKey(keyId: string | number): Promise<void> {
    delete this.doc.prekeys[String(keyId)];
  }

  async storeSession(encodedAddress: string, record: SessionRecordType): Promise<void> {
    this.doc.sessions[encodedAddress] = record;
  }

  async loadSession(encodedAddress: string): Promise<SessionRecordType | undefined> {
    return this.doc.sessions[encodedAddress];
  }

  hasSession(encodedAddress: string): boolean {
    return Boolean(this.doc.sessions[encodedAddress]);
  }

  dropSession(encodedAddress: string): void {
    delete this.doc.sessions[encodedAddress];
  }

  async loadSignedPreKey(keyId: string | number): Promise<KeyPairType | undefined> {
    const found = this.doc.signed[String(keyId)];
    return found ? pair(found) : undefined;
  }

  async storeSignedPreKey(keyId: string | number, keyPair: KeyPairType): Promise<void> {
    this.doc.signed[String(keyId)] = json(keyPair);
  }

  async removeSignedPreKey(keyId: string | number): Promise<void> {
    delete this.doc.signed[String(keyId)];
  }
}
