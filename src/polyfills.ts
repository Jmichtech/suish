import { Buffer } from "buffer";

// Pyth / aggregator SDKs expect a global Buffer in the browser.
const g = globalThis as unknown as { Buffer?: typeof Buffer };
if (!g.Buffer) g.Buffer = Buffer;
