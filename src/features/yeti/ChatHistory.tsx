import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lock, MessageCircle, Search, SquarePen, Trash2, X } from "lucide-react";
import type { Chat } from "./history";

export interface HistoryApi {
  chats: Chat[];
  activeId: string | null;
  open: (id: string) => void;
  remove: (id: string) => void;
  clearAll: () => void;
  newChat: () => void;
}

const DAY = 86_400_000;
const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

function group(chats: Chat[]) {
  const today = startOfDay(Date.now());
  const buckets: [string, Chat[]][] = [
    ["Today", []],
    ["Yesterday", []],
    ["Previous 7 days", []],
    ["Older", []],
  ];
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const i = c.updatedAt >= today ? 0 : c.updatedAt >= today - DAY ? 1 : c.updatedAt >= today - 7 * DAY ? 2 : 3;
    buckets[i][1].push(c);
  }
  return buckets.filter(([, list]) => list.length);
}

const stamp = (t: number) =>
  t >= startOfDay(Date.now())
    ? new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });

/** The list itself: shared by the desktop sidebar and the mobile slide-in page. */
function HistoryList({ api, onPicked, onClose }: { api: HistoryApi; onPicked?: () => void; onClose?: () => void }) {
  const [q, setQ] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    return group(s ? api.chats.filter((c) => c.title.toLowerCase().includes(s) || c.messages.some((m) => m.content.toLowerCase().includes(s))) : api.chats);
  }, [api.chats, q]);

  useEffect(() => {
    if (!confirmClear && !confirmDel) return;
    const t = setTimeout(() => (setConfirmClear(false), setConfirmDel(null)), 3500);
    return () => clearTimeout(t);
  }, [confirmClear, confirmDel]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between px-1 pb-3">
        <h2 className="text-base font-semibold">Chats</h2>
        {onClose && (
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Close chats">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <button
        onClick={() => {
          api.newChat();
          onPicked?.();
        }}
        className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground active:scale-[0.98]"
      >
        <SquarePen className="h-4 w-4" /> New chat
      </button>

      {api.chats.length > 3 && (
        <label className="mt-3 flex shrink-0 items-center gap-2 rounded-xl bg-background px-3 py-2 text-sm">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
        </label>
      )}

      <div className="-mx-1 mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        {api.chats.length === 0 ? (
          <div className="px-2 py-10 text-center">
            <MessageCircle className="mx-auto h-6 w-6 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">No chats yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Your conversations with Yeti show up here.</p>
          </div>
        ) : groups.length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-muted-foreground">No chats match “{q}”.</p>
        ) : (
          groups.map(([label, list]) => (
            <section key={label} className="mb-4">
              <h3 className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
              <ul className="space-y-0.5">
                {list.map((c) => {
                  const on = c.id === api.activeId;
                  const del = confirmDel === c.id;
                  return (
                    <li key={c.id} className={`group relative flex items-center rounded-xl ${on ? "bg-accent" : "hover:bg-accent"}`}>
                      {on && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-primary" />}
                      <button
                        onClick={() => {
                          api.open(c.id);
                          onPicked?.();
                        }}
                        className="min-w-0 flex-1 px-3 py-2.5 text-left"
                      >
                        <span className={`block truncate text-sm ${on ? "font-semibold" : "font-medium"}`}>{c.title}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                          {stamp(c.updatedAt)} · {c.messages.length} msg{c.messages.length === 1 ? "" : "s"}
                        </span>
                      </button>
                      <button
                        onClick={() => {
                          if (del) {
                            api.remove(c.id);
                            setConfirmDel(null);
                          } else setConfirmDel(c.id);
                        }}
                        className={`mr-1.5 shrink-0 rounded-lg p-2 transition ${del ? "bg-[oklch(0.62_0.2_25)] text-white" : "text-muted-foreground hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"} ${on && !del ? "lg:opacity-100" : ""}`}
                        aria-label={del ? `Confirm delete ${c.title}` : `Delete ${c.title}`}
                        title={del ? "Tap again to delete" : "Delete"}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-border pt-3">
        <p className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0" /> Encrypted on this device, for this account only.
        </p>
        {api.chats.length > 0 && (
          <button
            onClick={() => {
              if (confirmClear) {
                api.clearAll();
                setConfirmClear(false);
                onPicked?.();
              } else setConfirmClear(true);
            }}
            className={`mt-2 w-full rounded-xl py-2 text-sm font-medium ${confirmClear ? "bg-[oklch(0.62_0.2_25)] text-white" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
          >
            {confirmClear ? "Tap again to delete all chats" : "Clear history"}
          </button>
        )}
      </div>
    </div>
  );
}

/** Desktop: a fixed column beside the chat. */
export function HistorySidebar({ api }: { api: HistoryApi }) {
  return (
    <aside className="hidden h-[calc(100dvh-6.5rem)] rounded-3xl bg-card p-3 lg:sticky lg:top-20 lg:block" aria-label="Chat history">
      <HistoryList api={api} />
    </aside>
  );
}

/** Mobile (and the narrow Trade panel): a page that slides in from the left. */
export function HistoryDrawer({ api, open, onClose }: { api: HistoryApi; open: boolean; onClose: () => void }) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return createPortal(
    <div className={`fixed inset-0 z-[120] ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div onClick={onClose} className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`} />
      <div
        role="dialog"
        aria-label="Chat history"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchMove={(e) => {
          if (!touch.current) return;
          const dx = e.touches[0].clientX - touch.current.x;
          const dy = e.touches[0].clientY - touch.current.y;
          if (Math.abs(dx) > Math.abs(dy)) setDrag(Math.min(0, dx));
        }}
        onTouchEnd={() => {
          if (drag < -70) onClose();
          setDrag(0);
          touch.current = null;
        }}
        style={drag ? { transform: `translateX(${drag}px)`, transition: "none" } : undefined}
        className={`absolute inset-y-0 left-0 flex w-[86%] max-w-sm flex-col bg-card px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl transition-transform duration-300 ease-out ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <HistoryList api={api} onPicked={onClose} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );
}
