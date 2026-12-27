/** Swap · Perps · Predict switcher shared by the trading screens, like Jupiter's Trade tab. */
export function TradeTabs({ active, goTo }: { active: "swap" | "perps" | "predict"; goTo: (t: string) => void }) {
  const tabs = [
    { id: "swap", label: "Swap", to: "swap" },
    { id: "perps", label: "Perps", to: "trade" },
    { id: "predict", label: "Predict", to: "predict" },
  ] as const;
  return (
    <div className="-mx-4 mb-4 flex gap-5 border-b border-white/10 px-4">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => t.id !== active && goTo(t.to)}
          className={`relative pb-2.5 text-[17px] font-bold ${t.id === active ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {t.label}
          {t.id === active && <span className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-primary" />}
        </button>
      ))}
    </div>
  );
}
