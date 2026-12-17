/**
 * Small encrypted box for private app data (e.g. Ask Yeti chats).
 * The key is a random 256-bit AES-GCM key kept inside the encrypted vault, so the data is
 * readable only while the wallet is unlocked, and survives a password change.
 */
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function newDataKey(): string {
  return b64(crypto.getRandomValues(new Uint8Array(32)));
}

export async function importDataKey(raw: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", unb64(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  // Chunked to stay clear of argument-count limits on big payloads.
  let s = "";
  for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return "v1." + btoa(s);
}

export async function open<T>(key: CryptoKey, sealed: string): Promise<T> {
  if (!sealed.startsWith("v1.")) throw new Error("Unknown format");
  const raw = unb64(sealed.slice(3));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(0, 12) }, key, raw.subarray(12));
  return JSON.parse(new TextDecoder().decode(pt)) as T;
}
