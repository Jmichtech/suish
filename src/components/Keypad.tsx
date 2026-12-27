import { Delete } from "lucide-react";

export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "back" | "clear";

/** Apply one keypad press to a decimal string, keeping at most `decimals` places. */
export function applyKey(value: string, key: PadKey, decimals = 9): string {
  if (key === "clear") return "";
  if (key === "back") return value.slice(0, -1);
  if (key === ".") return value.includes(".") ? value : (value || "0") + ".";
  if (value === "0") return key;
  const next = value + key;
  const [, frac = ""] = next.split(".");
  if (frac.length > decimals) return value;
  if (next.replace(".", "").length > 18) return value;
  return next;
}

/** Jupiter-style number pad: shortcuts on the left, digits on the right. */
export function Keypad({ onKey, onPercent, percentEnabled = true }: { onKey: (k: PadKey) => void; onPercent?: (p: number) => void; percentEnabled?: boolean }) {
  const side = (label: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-12 rounded-2xl bg-card/80 text-xs font-bold tracking-wide text-foreground/90 active:scale-95 active:bg-accent disabled:opacity-30 border border-white/10"
    >
      {label}
    </button>
  );
  const key = (k: PadKey, label: React.ReactNode) => (
    <button
      type="button"
      key={k}
      onClick={() => onKey(k)}
      aria-label={k === "back" ? "Delete" : k === "." ? "Decimal point" : k}
      className="flex h-12 items-center justify-center rounded-2xl text-2xl font-semibold active:scale-95 active:bg-card"
    >
      {label}
    </button>
  );
  return (
    <div className="grid grid-cols-[4.5rem_1fr_1fr_1fr] gap-x-2 gap-y-1.5 select-none">
      {side("MAX", () => onPercent?.(1), !percentEnabled)}
      {key("1", "1")}
      {key("2", "2")}
      {key("3", "3")}
      {side("75%", () => onPercent?.(0.75), !percentEnabled)}
      {key("4", "4")}
      {key("5", "5")}
      {key("6", "6")}
      {side("50%", () => onPercent?.(0.5), !percentEnabled)}
      {key("7", "7")}
      {key("8", "8")}
      {key("9", "9")}
      {side("CLEAR", () => onKey("clear"))}
      {key(".", "·")}
      {key("0", "0")}
      {key("back", <Delete className="h-6 w-6 text-muted-foreground" />)}
    </div>
  );
}
