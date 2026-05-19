import {
  FilePlus2,
  FilePen,
  FlaskConical,
  CheckCircle2,
  Wrench,
  PackageOpen,
  PackageX,
  Lock,
  LockOpen,
  AlertTriangle,
  ShieldCheck,
  UserCheck,
  Pencil,
} from "lucide-react";
import type { ActivityEvent, AuditAction, UserRole } from "@/lib/types";

const actionMeta: Record<AuditAction, { Icon: typeof FilePlus2; label: string; tint: string }> = {
  CREATE:             { Icon: FilePlus2,     label: "created",            tint: "text-[var(--color-accent)] bg-[var(--color-accent-soft)]" },
  UPDATE:             { Icon: Pencil,        label: "updated",            tint: "text-[var(--color-muted)] bg-[var(--color-muted)]/10" },
  RUN_CREATE:         { Icon: FlaskConical,  label: "ran device test",    tint: "text-[var(--color-accent)] bg-[var(--color-accent-soft)]" },
  REF_RESULT_ENTRY_2: { Icon: FilePen,       label: "entered 2nd ref result", tint: "text-[var(--color-accent)] bg-[var(--color-accent-soft)]" },
  REF_RESULT_VERIFY:  { Icon: CheckCircle2,  label: "verified ref result", tint: "text-[var(--color-good)] bg-[var(--color-good)]/10" },
  STUDY_LOCK:         { Icon: Lock,          label: "locked study",       tint: "text-[var(--color-warn)] bg-[var(--color-warn)]/10" },
  STUDY_UNLOCK:       { Icon: LockOpen,      label: "unlocked study",     tint: "text-[var(--color-warn)] bg-[var(--color-warn)]/10" },
  LOT_RELEASE:        { Icon: PackageOpen,   label: "released lot",       tint: "text-[var(--color-good)] bg-[var(--color-good)]/10" },
  LOT_RECALL:         { Icon: PackageX,      label: "recalled lot",       tint: "text-[var(--color-bad)] bg-[var(--color-bad)]/10" },
  INSTRUMENT_EVENT:   { Icon: Wrench,        label: "logged instrument event", tint: "text-[var(--color-muted)] bg-[var(--color-muted)]/10" },
  DEVIATION_OPEN:     { Icon: AlertTriangle, label: "opened deviation",   tint: "text-[var(--color-bad)] bg-[var(--color-bad)]/10" },
  DEVIATION_CLOSE:    { Icon: CheckCircle2,  label: "closed deviation",   tint: "text-[var(--color-good)] bg-[var(--color-good)]/10" },
  COMPETENCY_ISSUE:   { Icon: UserCheck,     label: "issued competency",  tint: "text-[var(--color-accent)] bg-[var(--color-accent-soft)]" },
};

const roleLabel: Record<UserRole, string> = {
  admin: "admin",
  manager: "manager",
  qa_reviewer: "qa_reviewer",
  coordinator: "coordinator",
  engineer: "engineer",
  viewer: "viewer",
};

function ageLabel(iso: string) {
  const minutes = Math.floor((Date.parse("2026-05-19T14:30:00Z") - Date.parse(iso)) / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  return (
    <aside className="rounded-lg border bg-[var(--color-surface)] shadow-sm">
      <div className="border-b px-5 py-3">
        <h2 className="text-sm font-semibold">Recent activity</h2>
        <p className="text-xs text-[var(--color-muted)]">From <span className="font-mono">audit_event</span> · append-only · DB-enforced</p>
      </div>
      <ol className="divide-y">
        {events.map((e) => {
          const m = actionMeta[e.action];
          return (
            <li key={e.id} className="flex gap-3 px-5 py-3">
              <div className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${m.tint}`}>
                <m.Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm leading-snug">
                  <span className="font-medium">{e.actor_display_name}</span>
                  <span className="text-[var(--color-muted)]"> · {roleLabel[e.actor_role]} · </span>
                  <span>{m.label}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-[var(--color-muted)]">
                  {e.entity_label}
                  {e.study_code && <> · <span className="font-mono">{e.study_code}</span></>}
                  {e.signature_id && (
                    <> · <span className="inline-flex items-center gap-0.5 text-[var(--color-good)]"><ShieldCheck className="h-3 w-3" />signed</span></>
                  )}
                </div>
              </div>
              <div className="shrink-0 text-xs tabular-nums text-[var(--color-muted)]">{ageLabel(e.occurred_at)}</div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}