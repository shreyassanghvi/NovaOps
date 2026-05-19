import { Header } from "@/components/dashboard/header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { StudiesTable } from "@/components/dashboard/studies-table";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { studies, kpis, activity } from "@/lib/fixtures";

export default function DashboardPage() {
  return (
    <div className="min-h-screen">
      <Header />

      <main className="mx-auto max-w-[1400px] px-8 py-8">
        <div className="mb-6 flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Operations dashboard</h1>
            <p className="text-sm text-[var(--color-muted)]">
              Snapshot of active studies, recent device runs, and quality events.
              All figures are synthetic; the production system will scope this to your assignments.
            </p>
          </div>
          <div className="text-xs text-[var(--color-muted)]">
            Updated <span className="tabular-nums">2026-05-19 14:30 UTC</span> · build <span className="font-mono">demo-0a65178</span>
          </div>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((k) => (
            <KpiCard key={k.label} kpi={k} />
          ))}
        </section>

        <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2.1fr)_minmax(320px,1fr)]">
          <StudiesTable studies={studies} />
          <ActivityFeed events={activity} />
        </section>

        <footer className="mt-10 border-t pt-4 text-xs text-[var(--color-muted)]">
          Internal pilot console · synthetic data only · production system requires 21 CFR Part 11 validation
          (see <span className="font-mono">plan.md</span> § 0 and <span className="font-mono">docs/qms/11-GAP-ASSESSMENT.md</span>).
        </footer>
      </main>
    </div>
  );
}