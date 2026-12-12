// Password-based encryption for the local vault (WebCrypto: PBKDF2 + AES-GCM).

const ITERATIONS = 310_000;
/** Refuse vaults weaker than this (a tampered blob can't downgrade the key derivation). */
const MIN_ITERATIONS = 100_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface EncryptedBlob {
  v: 1;
  salt: string;
  iv: string;
  data: string;
  iterations: number;
}

function toB64(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptJson(value: unknown, password: string): Promise<EncryptedBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(value)));
  return { v: 1, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)), iterations: ITERATIONS };
}

/** Throws if the password is wrong (AES-GCM authentication fails). */
export async function decryptJson<T>(blob: EncryptedBlob, password: string): Promise<T> {
  return decryptWithKey<T>(blob, await vaultKeyFor(blob, password));
}

/**
 * A derived, non-extractable AES key plus the salt it came from. While the wallet is unlocked the
 * app keeps this instead of the password, so the password itself never sits in memory.
 */
export interface VaultKey {
  key: CryptoKey;
  salt: string;
  iterations: number;
}

export async function newVaultKey(password: string): Promise<VaultKey> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(password, salt, ITERATIONS), salt: toB64(salt), iterations: ITERATIONS };
}

export async function vaultKeyFor(blob: EncryptedBlob, password: string): Promise<VaultKey> {
  if (!Number.isInteger(blob.iterations) || blob.iterations < MIN_ITERATIONS) throw new Error("Vault uses unsafe settings");
  return { key: await deriveKey(password, fromB64(blob.salt), blob.iterations), salt: blob.salt, iterations: blob.iterations };
}

export async function encryptWithKey(value: unknown, vk: VaultKey): Promise<EncryptedBlob> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, vk.key, enc.encode(JSON.stringify(value)));
  return { v: 1, salt: vk.salt, iv: toB64(iv), data: toB64(new Uint8Array(data)), iterations: vk.iterations };
}

export async function decryptWithKey<T>(blob: EncryptedBlob, vk: VaultKey): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(blob.iv) }, vk.key, fromB64(blob.data));
  return JSON.parse(dec.decode(plain)) as T;
}
