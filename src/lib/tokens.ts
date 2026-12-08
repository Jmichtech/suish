import { normalizeStructTag } from "@mysten/sui/utils";

/** Popular mainnet tokens shown in the token picker (metadata is read on-chain). */
export const POPULAR_TOKENS: string[] = [
  "0x2::sui::SUI",
  "0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC",
  "0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI",
  "0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP",
  "0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL",
  "0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS",
].map((t) => normalizeStructTag(t));

export const USDC_TYPE = POPULAR_TOKENS[1];
export const LOFI_TYPE = POPULAR_TOKENS[2];

export function isCoinType(input: string): boolean {
  return /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][\w]*::[A-Za-z_][\w]*$/.test(input.trim());
}
