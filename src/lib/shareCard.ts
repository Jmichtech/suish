/** Draws a 1200×630 share card (the size X uses for large link previews) and returns a PNG. */
export interface CardContent {
  kicker: string; // small line above, e.g. "LOFI RUN · 2026-W51"
  headline: string; // big text, e.g. "4,210"
  sub: string; // e.g. "#1 this week — can you beat me?"
  accent?: string;
}

export async function renderCard(c: CardContent): Promise<Blob> {
  const W = 1200;
  const H = 630;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  const accent = c.accent ?? "#7dd3fc";

  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0b1630");
  sky.addColorStop(0.7, "#163a5c");
  sky.addColorStop(1, "#2b6a8a");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  // mountains
  const ridge = (base: number, amp: number, period: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = -period; x < W + period; x += period) {
      g.lineTo(x, base);
      g.lineTo(x + period / 2, base - amp);
      g.lineTo(x + period, base);
    }
    g.lineTo(W, H);
    g.closePath();
    g.fill();
  };
  ridge(470, 150, 420, "#1d4566");
  ridge(540, 110, 300, "#265a7e");
  g.fillStyle = "#e9f6ff";
  g.fillRect(0, 560, W, 70);

  // snow
  g.fillStyle = "rgba(255,255,255,0.75)";
  for (let i = 0; i < 90; i++) {
    g.beginPath();
    g.arc(((i * 137) % W) + ((i * 7) % 13), (i * 53) % 540, 1 + (i % 3), 0, Math.PI * 2);
    g.fill();
  }

  // brand
  g.fillStyle = "#ffffff";
  g.font = "700 44px system-ui, -apple-system, Segoe UI, sans-serif";
  const coin = await loadImage("/brand/suish-coin-512.png");
  if (coin) {
    g.drawImage(coin, 56, 52, 64, 64);
    g.fillText("Suish", 134, 100);
  } else {
    g.fillText("Suish", 70, 100);
  }

  g.fillStyle = accent;
  g.font = "600 30px system-ui, -apple-system, Segoe UI, sans-serif";
  g.fillText(c.kicker.toUpperCase(), 70, 210);

  g.fillStyle = "#ffffff";
  let size = 150;
  g.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
  while (g.measureText(c.headline).width > W - 140 && size > 60) {
    size -= 10;
    g.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
  }
  g.fillText(c.headline, 70, 210 + size + 10);

  g.fillStyle = "#e0f2fe";
  g.font = "500 40px system-ui, -apple-system, Segoe UI, sans-serif";
  g.fillText(c.sub, 70, 210 + size + 80);

  g.fillStyle = "#0b1630";
  g.font = "600 26px system-ui, -apple-system, Segoe UI, sans-serif";
  g.fillText("suish.vercel.app · the Sui super-wallet · @lofitheyeti", 70, 605);

  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't draw the card"))), "image/png"));
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
