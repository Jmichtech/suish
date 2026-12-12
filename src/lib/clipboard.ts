/**
 * Copy a recovery phrase or private key, then wipe the clipboard after 60s so it doesn't sit
 * there for other apps (or a later accidental paste) to pick up.
 */
export async function copySecret(text: string, clearAfterMs = 60_000): Promise<void> {
  await navigator.clipboard?.writeText(text);
  window.setTimeout(async () => {
    try {
      // Only clear if it's still our secret; browsers may refuse reads, so fall back to clearing.
      const now = await navigator.clipboard.readText().catch(() => text);
      if (now === text) await navigator.clipboard.writeText("");
    } catch {
      /* page not focused — the browser blocks clipboard writes; nothing more we can do */
    }
  }, clearAfterMs);
}
