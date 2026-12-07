/**
 * Runtime shims the Signal Protocol port needs on React Native (Hermes).
 *
 * - `crypto.getRandomValues` comes from expo-crypto (the OS CSPRNG). It must be
 *   installed before libsignal and its bundled msrcrypto load, because msrcrypto
 *   seeds itself from `window.crypto` at import time.
 * - libsignal's AES-CBC / HMAC / SHA-512 then run on msrcrypto's `subtle`
 *   (pure JS); curve25519 runs as asm.js (Hermes has no WebAssembly).
 *
 * Import this module before anything from "@privacyresearch/libsignal-protocol-typescript".
 */
import { getRandomValues } from "expo-crypto";

type RandomFill = <T extends ArrayBufferView | null>(array: T) => T;

const scope = globalThis as unknown as { window?: unknown; crypto?: { getRandomValues?: RandomFill; subtle?: unknown } };
if (!scope.window) scope.window = globalThis;
const fill: RandomFill = (array) => {
  if (array) getRandomValues(array as unknown as Uint8Array);
  return array;
};
if (!scope.crypto) scope.crypto = { getRandomValues: fill };
else if (typeof scope.crypto.getRandomValues !== "function") scope.crypto.getRandomValues = fill;

export const randomFill = fill;
