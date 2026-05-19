import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { Kpi } from "@/lib/types";
import { cn } from "@/lib/cn";

function DeltaPill({ delta }: { delta: NonNullable<Kpi["delta"]> }) {
  const Icon = delta.dir === "up" ? ArrowUpRight : delta.dir === "down" ? ArrowDownRight : Minus;
  const color =
    delta.dir === "up"
      ? "text-[var(--color-good)] bg-[var(--color-good)]/10"
      : delta.dir === "down"
        ? "text-[var(--color-bad)] bg-[var(--color-bad)]/10"
        : "text-[var(--color-muted)] bg-[var(--color-muted)]/10";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium", color)}>
      <Icon className="h-3 w-3" />
      {delta.pct.toFixed(1)}%
      <span className="text-[var(--color-muted)] font-normal">{delta.window}</span>
    </span>
  );
}

export function KpiCard({ kpi }: { kpi: Kpi }) {
  return (
    <div className="rounded-lg border bg-[var(--color-surface)] p-5 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-[var(--color-muted)]">{kpi.label}</div>
      <div className="mt-2 flex items-baseline gap-3">
        <span className="text-3xl font-semibold tabular-nums tracking-tight">{kpi.value}</span>
        {kpi.delta && <DeltaPill delta={kpi.delta} />}
      </div>
      {kpi.hint && <div className="mt-2 text-xs text-[var(--color-muted)]">{kpi.hint}</div>}
    </div>
  );
}