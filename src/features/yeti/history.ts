import { useCallback, useEffect, useRef, useState } from "react";
import { PRIVATE_PREFIX, useWallet } from "../../wallet/WalletProvider";

export type ChatMsg = { role: "user" | "assistant"; content: string };
export interface Chat {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMsg[];
}

const MAX_CHATS = 50;
const MAX_MESSAGES = 80;
const keyFor = (address: string) => `${PRIVATE_PREFIX}yeti.v1.${address}`;
const LEGACY = "suish.yeti.chat.v1"; // old per-tab chat (sessionStorage)

const newId = () => crypto.getRandomValues(new Uint32Array(2)).join("-");
const titleOf = (msgs: ChatMsg[]) => {
  const first = msgs.find((m) => m.role === "user")?.content.trim() ?? "New chat";
  return first.length > 48 ? first.slice(0, 47) + "…" : first;
};

/**
 * Ask Yeti chat history for one account: encrypted with the wallet's data key and kept in this
 * browser's storage, one history per address.
 */
export function useYetiHistory(address: string) {
  const { sealPrivate, openPrivate, status } = useWallet();
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const loadedFor = useRef<string | null>(null);
  const activeRef = useRef<string | null>(null);

  // Load (and migrate the old per-tab chat once).
  useEffect(() => {
    if (!address || status !== "unlocked") return;
    let cancelled = false;
    setReady(false);
    (async () => {
      let list: Chat[] = [];
      const sealed = localStorage.getItem(keyFor(address));
      if (sealed) {
        try {
          list = (await openPrivate<{ chats: Chat[] }>(sealed)).chats ?? [];
        } catch {
          list = []; // unreadable (e.g. wallet was reset) — start fresh
        }
      }
      try {
        const legacy = JSON.parse(sessionStorage.getItem(LEGACY) || "{}");
        const old: ChatMsg[] = Array.isArray(legacy[address]) ? legacy[address] : [];
        if (old.length) {
          list = [{ id: newId(), title: titleOf(old), updatedAt: Date.now(), messages: old }, ...list];
          delete legacy[address];
          sessionStorage.setItem(LEGACY, JSON.stringify(legacy));
        }
      } catch {
        /* ignore */
      }
      if (cancelled) return;
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      loadedFor.current = address;
      setChats(list);
      activeRef.current = null;
      setActiveId(null); // open on a fresh chat; past ones are in History
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [address, status, openPrivate]);

  // Save whenever chats change (encrypted).
  useEffect(() => {
    if (!ready || loadedFor.current !== address) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const sealed = await sealPrivate({ chats: chats.slice(0, MAX_CHATS) });
        if (!cancelled && loadedFor.current === address) localStorage.setItem(keyFor(address), sealed);
      } catch {
        /* locked or storage full — keep in memory */
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [chats, ready, address, sealPrivate]);

  const active = chats.find((c) => c.id === activeId) ?? null;

  // The active id also lives in a ref: a reply arrives after an await, when the render that
  // started the request still holds the old id.
  const select = (id: string | null) => {
    activeRef.current = id;
    setActiveId(id);
  };

  /** Replace the active chat's messages; creates the chat on its first message. */
  const setMessages = useCallback((msgs: ChatMsg[]) => {
    const trimmed = msgs.slice(-MAX_MESSAGES);
    let id = activeRef.current;
    if (!id) {
      if (!trimmed.length) return;
      id = newId();
      select(id);
    }
    const chatId = id;
    setChats((cur) => {
      const existing = cur.find((c) => c.id === chatId);
      const chat: Chat = existing
        ? { ...existing, messages: trimmed, title: existing.messages.length ? existing.title : titleOf(trimmed), updatedAt: Date.now() }
        : { id: chatId, title: titleOf(trimmed), updatedAt: Date.now(), messages: trimmed };
      return [chat, ...cur.filter((c) => c.id !== chatId)].slice(0, MAX_CHATS);
    });
  }, []);

  return {
    ready,
    chats,
    active,
    messages: active?.messages ?? [],
    setMessages,
    newChat: () => select(null),
    openChat: (id: string) => select(id),
    deleteChat: (id: string) => {
      setChats((cur) => cur.filter((c) => c.id !== id));
      if (id === activeRef.current) select(null);
    },
    clearAll: () => {
      setChats([]);
      select(null);
    },
  };
}
