import type { ReactNode } from "react";

export function ComingSoon({ icon, title, blurb }: { icon: ReactNode; title: string; blurb: string }) {
  return (
    <div className="flex flex-col items-center rounded-3xl bg-card/60 px-6 py-12 text-center border border-white/10">
      <div className="mb-4 rounded-2xl bg-accent p-4 text-primary [&_svg]:h-8 [&_svg]:w-8">{icon}</div>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-2 max-w-xs text-sm text-muted-foreground">{blurb}</p>
      <span className="mt-4 rounded-full bg-accent px-3 py-1 text-xs text-muted-foreground">Coming soon</span>
    </div>
  );
}
