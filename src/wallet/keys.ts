import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Secp256k1Keypair } from "@mysten/sui/keypairs/secp256k1";
import { Secp256r1Keypair } from "@mysten/sui/keypairs/secp256r1";
import { decodeSuiPrivateKey, type Keypair } from "@mysten/sui/cryptography";

/** One entry in the encrypted vault. */
export type VaultAccount =
  | { id: string; name: string; kind: "mnemonic"; mnemonicId: string; index: number }
  | { id: string; name: string; kind: "privateKey"; privateKey: string };

export interface VaultData {
  mnemonics: Record<string, string>; // mnemonicId -> phrase
  accounts: VaultAccount[];
  /** Random AES key for private app data (Ask Yeti chats). Added on first use. */
  dataKey?: string;
}

export function newMnemonic(): string {
  return generateMnemonic(wordlist, 128); // 12 words
}

export function normalizeMnemonic(input: string): string {
  return input.trim().toLowerCase().split(/\s+/).join(" ");
}

export function isValidMnemonic(input: string): boolean {
  return validateMnemonic(normalizeMnemonic(input), wordlist);
}

export function derivationPath(index: number) {
  return `m/44'/784'/${index}'/0'/0'`;
}

export function keypairFromMnemonic(mnemonic: string, index: number): Keypair {
  return Ed25519Keypair.deriveKeypair(mnemonic, derivationPath(index));
}

/** Accepts a bech32 `suiprivkey…` string (Ed25519, Secp256k1 or Secp256r1). */
export function keypairFromPrivateKey(privateKey: string): Keypair {
  const { scheme, secretKey } = decodeSuiPrivateKey(privateKey.trim());
  switch (scheme) {
    case "ED25519":
      return Ed25519Keypair.fromSecretKey(secretKey);
    case "Secp256k1":
      return Secp256k1Keypair.fromSecretKey(secretKey);
    case "Secp256r1":
      return Secp256r1Keypair.fromSecretKey(secretKey);
    default:
      throw new Error(`Unsupported key type: ${scheme}`);
  }
}

export function isValidPrivateKey(input: string): boolean {
  try {
    keypairFromPrivateKey(input);
    return true;
  } catch {
    return false;
  }
}

export function keypairFor(account: VaultAccount, data: VaultData): Keypair {
  if (account.kind === "privateKey") return keypairFromPrivateKey(account.privateKey);
  const phrase = data.mnemonics[account.mnemonicId];
  if (!phrase) throw new Error("Recovery phrase missing for this account");
  return keypairFromMnemonic(phrase, account.index);
}

export function randomId(): string {
  return crypto.randomUUID();
}
