import { Activity, ShieldCheck } from "lucide-react";
import { currentUser } from "@/lib/fixtures";

const roleLabel: Record<typeof currentUser.role, string> = {
  admin: "Admin",
};

export function Header() {
  return (
    <header className="sticky top-0 z-10 border-b bg-[var(--color-surface)]/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-8 py-4">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-md bg-[var(--color-accent)] text-white">
            <Activity className="h-5 w-5" strokeWidth={2.25} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight">NovelDx</span>
              <span className="text-sm text-[var(--color-muted)]">/ Clinical &amp; Pilot Ops Console</span>
            </div>
            <div className="text-xs text-[var(--color-muted)]">Internal · pilot deployments · IVD performance vs central lab PCR</div>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-synth)]/30 bg-[var(--color-synth)]/8 px-3 py-1 text-xs font-medium text-[var(--color-synth)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            SYNTHETIC DATA · no PHI
          </span>
          <div className="flex items-center gap-3 border-l pl-4">
            <div className="text-right">
              <div className="text-sm font-medium leading-tight">{currentUser.displayName}</div>
              <div className="text-xs text-[var(--color-muted)] leading-tight">{roleLabel[currentUser.role]} · MFA verified</div>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-full bg-[var(--color-accent-soft)] text-sm font-semibold text-[var(--color-accent)]">
              DD
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}