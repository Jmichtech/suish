/** Suish mark: the snowflake coin with the swoosh S, plus the name. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2">
      <img src="/brand/suish-coin.svg" width={size} height={size} alt="" aria-hidden="true" className="shrink-0" />
      <span className="text-lg font-bold tracking-tight">Suish</span>
    </div>
  );
}
