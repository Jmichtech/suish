/**
 * Where Suish's small backend lives. On suish.vercel.app (and local dev) it's same-origin;
 * when the app is served from Walrus Sites (suish.wal.app) it calls the Vercel deployment,
 * which allows that origin via CORS.
 */
const host = typeof location !== "undefined" ? location.hostname : "";
const sameOrigin = host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app");
export const API_ORIGIN = sameOrigin ? location.origin : "https://suish.vercel.app";
export const api = (path: string) => `${API_ORIGIN}${path}`;
