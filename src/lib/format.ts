/** Convert a raw integer balance string into a decimal number. */
export function toDecimal(raw: string | bigint, decimals: number): number {
  const value = typeof raw === "bigint" ? raw : BigInt(raw || "0");
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const frac = value % base;
  return Number(whole) + Number(frac) / Number(base);
}

/** Rounds DOWN to `decimals` places and returns plain text (no "1e-7"), for filling amount inputs. */
export function floorAmount(value: number, decimals: number): string {
  if (!(value > 0)) return "";
  const d = Math.max(0, Math.min(decimals, 9));
  const f = Math.floor(value * 10 ** d) / 10 ** d;
  const s = f.toFixed(d);
  return d ? s.replace(/\.?0+$/, "") : s;
}

export function formatAmount(value: number, maxDigits = 4): string {
  if (value === 0) return "0";
  if (value < 0.0001) return "<0.0001";
  return value.toLocaleString("en-US", {
    maximumFractionDigits: value >= 1000 ? 2 : maxDigits,
  });
}

export function formatUsd(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  if (value > 0 && value < 0.01) return "<$0.01";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Short ticker-style label for a coin type when metadata is missing. */
export function coinTypeLabel(coinType: string): string {
  return coinType.split("::").pop() ?? coinType;
}
