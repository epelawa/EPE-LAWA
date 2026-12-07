// End-to-end encryption engine: the Signal TS port running on msrcrypto's
// SubtleCrypto (what the phone uses under Hermes), our byte helpers, and the
// envelope wire format the server stores.
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");
const requireMobile = createRequire(mobileRoot + "package.json");

globalThis.window ??= globalThis;
const msr = requireMobile("@privacyresearch/libsignal-protocol-typescript/lib/msrcrypto");
msr.initPrng?.(Array.from(webcrypto.getRandomValues(new Uint8Array(48))));
const signal = requireMobile("@privacyresearch/libsignal-protocol-typescript");
signal.setWebCrypto({ subtle: msr.subtle, getRandomValues: (a) => webcrypto.getRandomValues(a) });
const bytes = await import("../apps/mobile/src/features/chat/crypto/bytes.ts");

class MemoryStore {
  constructor(identity, registrationId) { this.identity = identity; this.registrationId = registrationId; this.map = new Map(); }
  async getIdentityKeyPair() { return this.identity; }
  async getLocalRegistrationId() { return this.registrationId; }
  async isTrustedIdentity() { return true; }
  async saveIdentity(id, key) { this.map.set(`id:${id}`, key); return false; }
  async loadPreKey(id) { return this.map.get(`pk:${id}`); }
  async storePreKey(id, key) { this.map.set(`pk:${id}`, key); }
  async removePreKey(id) { this.map.delete(`pk:${id}`); }
  async loadSignedPreKey(id) { return this.map.get(`spk:${id}`); }
  async storeSignedPreKey(id, key) { this.map.set(`spk:${id}`, key); }
  async removeSignedPreKey(id) { this.map.delete(`spk:${id}`); }
  async loadSession(id) { return this.map.get(`s:${id}`); }
  async storeSession(id, record) { this.map.set(`s:${id}`, record); }
}

const viaDirectory = (buffer) => bytes.toArrayBuffer(bytes.fromBase64(bytes.toBase64(buffer)));
async function device(registrationId) {
  const identity = await signal.KeyHelper.generateIdentityKeyPair();
  const store = new MemoryStore(identity, registrationId);
  const pre = await signal.KeyHelper.generatePreKey(7);
  await store.storePreKey(7, pre.keyPair);
  const signed = await signal.KeyHelper.generateSignedPreKey(identity, 1);
  await store.storeSignedPreKey(1, signed.keyPair);
  return {
    store,
    bundle: {
      registrationId, identityKey: viaDirectory(identity.pubKey),
      signedPreKey: { keyId: 1, publicKey: viaDirectory(signed.keyPair.pubKey), signature: viaDirectory(signed.signature) },
      preKey: { keyId: 7, publicKey: viaDirectory(pre.keyPair.pubKey) },
    },
  };
}
const toWire = (m) => ({ t: m.type, b: bytes.toBase64(bytes.binaryToBytes(m.body)) });
const fromWire = (e) => bytes.bytesToBinary(bytes.fromBase64(e.b));

test("UTF-8 and base64 helpers round-trip Yoruba text and emoji", () => {
  const text = "Ẹ káàárọ̀ 👋 Epe — ọjà";
  assert.equal(bytes.utf8Decode(bytes.utf8Encode(text)), text);
  assert.deepEqual([...bytes.utf8Encode(text)], [...new TextEncoder().encode(text)]);
  const random = webcrypto.getRandomValues(new Uint8Array(1000));
  assert.deepEqual([...bytes.fromBase64(bytes.toBase64(random))], [...random]);
  assert.equal(bytes.toBase64(random), Buffer.from(random).toString("base64"));
  assert.ok(bytes.equalBytes(random, random.slice()));
  assert.ok(!bytes.equalBytes(random, random.slice(1)));
});

test("X3DH + Double Ratchet on msrcrypto: first message, reply, replay refused", async () => {
  const alice = await device(11);
  const bob = await device(22);
  const bobAddress = new signal.SignalProtocolAddress("bob", 5);
  const aliceAddress = new signal.SignalProtocolAddress("alice", 9);
  await new signal.SessionBuilder(alice.store, bobAddress).processPreKey(bob.bundle);
  const content = { t: "text", body: "Ẹ káàárọ̀ 👋" };
  const first = toWire(await new signal.SessionCipher(alice.store, bobAddress).encrypt(bytes.toArrayBuffer(bytes.utf8Encode(JSON.stringify(content)))));
  assert.equal(first.t, 3, "first message carries the prekey bundle");
  const opened = await new signal.SessionCipher(bob.store, aliceAddress).decryptPreKeyWhisperMessage(fromWire(first), "binary");
  assert.deepEqual(JSON.parse(bytes.utf8Decode(opened)), content);
  assert.equal(await bob.store.loadPreKey(7), undefined, "one-time prekey is used up");

  const reply = toWire(await new signal.SessionCipher(bob.store, aliceAddress).encrypt(bytes.toArrayBuffer(bytes.utf8Encode("reply"))));
  assert.equal(reply.t, 1);
  assert.equal(bytes.utf8Decode(await new signal.SessionCipher(alice.store, bobAddress).decryptWhisperMessage(fromWire(reply), "binary")), "reply");

  await assert.rejects(() => new signal.SessionCipher(bob.store, aliceAddress).decryptPreKeyWhisperMessage(fromWire(first), "binary"));
  const tampered = { ...reply, b: bytes.toBase64(bytes.fromBase64(reply.b).map((b, i) => (i === 20 ? b ^ 1 : b))) };
  await assert.rejects(() => new signal.SessionCipher(alice.store, bobAddress).decryptWhisperMessage(fromWire(tampered), "binary"));
});

test("safety numbers are 60 digits and identical on both phones", async () => {
  const generator = new signal.FingerprintGenerator(5200);
  const mine = bytes.toArrayBuffer(bytes.utf8Encode("keyA1|keyA2"));
  const theirs = bytes.toArrayBuffer(bytes.utf8Encode("keyB1"));
  const a = await generator.createFor("alice", mine, "bob", theirs);
  const b = await generator.createFor("bob", theirs, "alice", mine);
  assert.match(a, /^\d{60}$/);
  assert.equal(a, b);
});

test("the client engine keeps plaintext off the server", () => {
  const engine = mobile("src/features/chat/engine.ts");
  assert.match(engine, /kind: "e2ee", body: null/);
  assert.match(engine, /serverMedia\(content\.media, true\)/);
  const media = mobile("src/features/chat/media.ts");
  assert.match(media, /if \(e2ee\) return \{ key: media\.key, size: media\.size \}/);
  assert.match(media, /aesEncryptAsync\(await source\.bytes\(\), key\)/);
  const e2ee = mobile("src/features/chat/crypto/e2ee.ts");
  assert.match(e2ee, /p_users: \[userId, peerId\]/, "safety number covers both people's devices");
  assert.match(e2ee, /device_pending/);
  const vault = mobile("src/features/chat/crypto/vault.ts");
  assert.match(vault, /AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY/);
});
