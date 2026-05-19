import { Lock, Play, FileCheck2, Hourglass } from "lucide-react";
import type { Study, StudyStatus } from "@/lib/types";
import { cn } from "@/lib/cn";

const statusMeta: Record<StudyStatus, { label: string; cls: string; Icon: typeof Lock }> = {
  active:   { label: "Active",   cls: "text-[var(--color-good)] bg-[var(--color-good)]/10 border-[var(--color-good)]/20",  Icon: Play },
  locked:   { label: "Locked",   cls: "text-[var(--color-warn)] bg-[var(--color-warn)]/10 border-[var(--color-warn)]/20",  Icon: Lock },
  closed:   { label: "Closed",   cls: "text-[var(--color-muted)] bg-[var(--color-muted)]/10 border-[var(--color-muted)]/20", Icon: FileCheck2 },
  planning: { label: "Planning", cls: "text-[var(--color-accent)] bg-[var(--color-accent-soft)] border-[var(--color-accent)]/20", Icon: Hourglass },
};

function StatusBadge({ status }: { status: StudyStatus }) {
  const m = statusMeta[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium", m.cls)}>
      <m.Icon className="h-3 w-3" />
      {m.label}
    </span>
  );
}

function ConcordanceCell({ value }: { value: number | null }) {
  if (value === null) return <span className="text-[var(--color-muted)]">—</span>;
  const tone =
    value >= 95 ? "text-[var(--color-good)]" : value >= 92 ? "text-[var(--color-warn)]" : "text-[var(--color-bad)]";
  return <span className={cn("font-medium tabular-nums", tone)}>{value.toFixed(1)}%</span>;
}

function ageLabel(iso: string) {
  const minutes = Math.floor((Date.parse("2026-05-19T14:30:00Z") - Date.parse(iso)) / 60000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

export function StudiesTable({ studies }: { studies: Study[] }) {
  return (
    <div className="rounded-lg border bg-[var(--color-surface)] shadow-sm">
      <div className="flex items-center justify-between border-b px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold">Studies</h2>
          <p className="text-xs text-[var(--color-muted)]">All studies in this org · scoped by user assignment in production</p>
        </div>
        <span className="text-xs text-[var(--color-muted)]">{studies.length} rows</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
              <th className="px-5 py-2.5 font-medium">Code</th>
              <th className="px-3 py-2.5 font-medium">Title</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium text-right">Sites</th>
              <th className="px-3 py-2.5 font-medium text-right">Specimens</th>
              <th className="px-3 py-2.5 font-medium text-right">Runs</th>
              <th className="px-3 py-2.5 font-medium text-right">Concordance</th>
              <th className="px-5 py-2.5 font-medium text-right">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {studies.map((s, i) => (
              <tr key={s.id} className={cn("border-t hover:bg-[var(--color-bg)]/60 transition-colors", i % 2 === 1 && "bg-[var(--color-bg)]/30")}>
                <td className="px-5 py-3 font-mono text-xs">{s.code}</td>
                <td className="px-3 py-3 max-w-[420px]">
                  <div className="truncate">{s.title}</div>
                </td>
                <td className="px-3 py-3"><StatusBadge status={s.status} /></td>
                <td className="px-3 py-3 text-right tabular-nums">{s.sites}</td>
                <td className="px-3 py-3 text-right tabular-nums">{s.specimens.toLocaleString()}</td>
                <td className="px-3 py-3 text-right tabular-nums">{s.runs.toLocaleString()}</td>
                <td className="px-3 py-3 text-right"><ConcordanceCell value={s.concordancePct} /></td>
                <td className="px-5 py-3 text-right text-xs text-[var(--color-muted)] tabular-nums">{ageLabel(s.lastActivityAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}