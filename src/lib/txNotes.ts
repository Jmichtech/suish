/**
 * Small labels Suish attaches to transactions it sends ("Swap via Cetus", "Stake with Mysten-1"),
 * so receipts can say what happened in plain words. Kept on this device only; no amounts or keys.
 */
export interface TxNote {
  title?: string;
  via?: string;
  detail?: string;
}

const KEY = "suish.txnotes.v1";
const MAX = 400;

function readAll(): Record<string, TxNote & { t: number }> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

export function saveTxNote(digest: string, note: TxNote) {
  try {
    const all = readAll();
    all[digest] = { ...note, t: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > MAX) keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - MAX).forEach((k) => delete all[k]);
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage full or private mode: receipts just use on-chain data */
  }
}

export function getTxNote(digest: string): TxNote | null {
  const n = readAll()[digest];
  return n ? { title: n.title, via: n.via, detail: n.detail } : null;
}
