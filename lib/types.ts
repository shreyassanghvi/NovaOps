export type DataClassification = "SYNTHETIC";

export type UserRole = "admin" | "manager" | "qa_reviewer" | "coordinator" | "engineer" | "viewer";

export type StudyStatus = "planning" | "active" | "locked" | "closed";

export type Study = {
  id: string;
  code: string;
  title: string;
  status: StudyStatus;
  sites: number;
  specimens: number;
  runs: number;
  concordancePct: number | null;
  lastActivityAt: string;
  data_classification: DataClassification;
};

export type Kpi = {
  label: string;
  value: string | number;
  delta?: { dir: "up" | "down" | "flat"; pct: number; window: string } | null;
  hint?: string;
};

export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "RUN_CREATE"
  | "REF_RESULT_ENTRY_2"
  | "REF_RESULT_VERIFY"
  | "STUDY_LOCK"
  | "STUDY_UNLOCK"
  | "LOT_RELEASE"
  | "LOT_RECALL"
  | "INSTRUMENT_EVENT"
  | "DEVIATION_OPEN"
  | "DEVIATION_CLOSE"
  | "COMPETENCY_ISSUE";

export type ActivityEvent = {
  id: string;
  occurred_at: string;
  actor_display_name: string;
  actor_role: UserRole;
  action: AuditAction;
  entity_table: string;
  entity_label: string;
  study_code?: string;
  signature_id?: string;
};