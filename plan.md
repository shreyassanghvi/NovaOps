# NovaOps — Plan Log

Append-only design/spec log per CLAUDE.md Rule 7. Newest sections at the bottom. Canonical and only location: `./plan.md`. No mirror copies in the repo tree.

---

## 2026-05-18 — Clinical & Pilot Ops Console (NovelDx)

**Status:** superseded in part by Rev 1 (see § "2026-05-19 — Spec amendments (Rev 1)" below) — read with amendments applied
**Scope:** validation-ready skeleton + clinical-ops domain model + specimen/result entities + QMS doc placeholders
**Stack:** Next.js 15 (App Router, TypeScript) · Supabase (Auth + Postgres + Storage) · Drizzle ORM · Vercel
**Data:** synthetic only; `data_classification = 'SYNTHETIC'` enforced by DB CHECK on every clinical row

---

### 0. Scope and regulatory notice

This spec defines an internal "Clinical & Pilot Ops Console" for Novel Microdevices (NovelDx) to manage early clinical studies and pilot deployments of the NovelDx point-of-care PCR platform. **The application handles synthetic data only**; it is not validated under 21 CFR Part 11, does not handle PHI, and is not a substitute for the future regulated system.

The build is intentionally a **validation-ready skeleton**: every security and audit primitive that a Part 11-validated system would require is present and structurally enforced, so the future regulated build can adopt this architecture without re-deriving it. The "honest gap" between this skeleton and a validated production system is enumerated in `docs/qms/11-GAP-ASSESSMENT.md`.

#### 0.1 Non-goals (locked, do not creep)

- Real PHI handling, de-identification pipelines, data ingest from external systems.
- HL7/FHIR or LIS/LIMS integration with reference labs.
- Direct instrument telemetry / device-to-cloud pipeline.
- Sponsor portal / external user access.
- 21 CFR Part 11 validation execution. The QMS docs are scaffolds, not completed evidence.
- ISO 27001 / SOC 2 attestation for this app (Supabase + Vercel each have their own).
- Production deployment with the stubbed MFA provider — the app refuses to boot in this configuration.

#### 0.2 Locked decisions (cross-section reference)

| # | Decision | Rationale |
|---|---|---|
| D-01 | Stack: Next.js + Supabase Auth + Supabase Postgres + RLS + Drizzle, deployed on Vercel | User constraint (Vercel deployment) + peak-security framing |
| D-02 | Tenancy: single-tenant (NovelDx only). No `org_id` columns. | Internal tool, no multi-org need on day one |
| D-03 | Auth: real Supabase Auth on day one. Data still synthetic. | "Peak security, prod in a day" framing |
| D-04 | Audit on writes (`audit_event`), lightweight access log on reads (`access_log`). | Matches Part 11 §11.10(e) without inflating audit table |
| D-05 | E-signatures required only on high-stakes workflow events (lock, close, release, recall, decommission, amend, approve, revoke competency). | FDA / industry norm; avoids friction on routine CRUD |
| D-06 | Architecture: Hybrid — DB-guarded audit via `SECURITY DEFINER` functions + service-layer ergonomics + RLS as third backstop. | Tamper-evidence by construction, not by discipline |
| D-07 | User roles: `admin`, `manager`, `qa_reviewer`, `coordinator`, `engineer`, `viewer` (six). Plus reserved `SYSTEM` actor. | Enables Part 11 dual-control via qa_reviewer separation |
| D-08 | DB roles: `app_role`, `migrations_role`, `definer_role` (three Postgres roles, non-human) | Defense-in-depth: app cannot directly mutate clinical or audit tables |
| D-09 | Specimen-centric domain model. No `subject` entity. No PHI fields in schema. | Pivot from original brief; matches IVD performance evaluation use case |
| D-10 | Both qualitative AND quantitative results stored per run | Enables concordance AND Ct-value agreement analyses |
| D-11 | Reference lab results: dual blind entry by different users, then qa_reviewer verification with e-sig. Few partner labs, manual UI entry with PDF attachment. | GCP standard for manual data entry |
| D-12 | Aliquots modeled as first-class entity; runs and reference lab results point at `aliquot_id`, not `specimen_id` | Honest traceability for discordance investigation |
| D-13 | Cartridges single-use; cartridge lots with release (dual-sig) and recall (single-sig, fast) | Recall must be fast; release must be deliberate |
| D-14 | Operator competency required and enforced in DEFINER fn before any `device_test_run` insert | CLIA + Part 11 friendly |
| D-15 | Daily instrument QC required; window tunable per `protocol_version.qc_validity_hours` (default 24) | Different sites/protocols want different cadences |
| D-16 | Specimen chain-of-custody as a separate append-only event table | Multi-site shipping in scope; needed for honest custody story |
| D-17 | Batch grouping via free-text `batch_label` on `device_test_run`, no formal batch entity | Cheap query slice; full entity over-engineered for pilot |
| D-18 | MFA required for every role. Stub provider for now; real provider mandatory for production boot. | Peak-security framing; pluggable interface for future swap |
| D-19 | No public REST API. Reads = Server Components, mutations = Server Actions. JSON Route Handlers only for MFA, e-sig completion, file proxy, export, health, auth callback. | Closed internal tool; minimal attack surface |
| D-20 | Rate limiting via Postgres counter table + `fn_rate_check`, not Vercel KV | One less managed vendor |
| D-21 | `EXPORT` audit captures filter summary + row count, not full ID set or payload hash | Scaled-back option chosen; payload-hash overkill for synthetic data |
| D-22 | `11-GAP-ASSESSMENT.md` is the honest enumeration of every concession the skeleton makes | Makes future handoff to validated system unambiguous |

---

### 1. System architecture

```
┌──────────────────────────────────────────────────────────────────┐
│  Browser (Next.js client components, minimal JS)                 │
│  - Supabase Auth session cookie (HttpOnly, Secure, SameSite=Lax) │
└────────────────────────┬─────────────────────────────────────────┘
                         │  HTTPS
┌────────────────────────▼─────────────────────────────────────────┐
│  Vercel runtime — Next.js App Router (Node runtime for DB paths) │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ Server Components / Server Actions / Route Handlers        │  │
│  │   (THIN — auth check + call service, render response)      │  │
│  └────────────────────────┬───────────────────────────────────┘  │
│  ┌────────────────────────▼───────────────────────────────────┐  │
│  │ Service layer  (lib/services/*.ts)                         │  │
│  │   - getCurrentUser() → real Supabase user + role           │  │
│  │   - RBAC checks, e-sig orchestration, reason capture       │  │
│  │   - Calls DB functions via Drizzle (raw fn invocations)    │  │
│  └────────────────────────┬───────────────────────────────────┘  │
│  ┌────────────────────────▼───────────────────────────────────┐  │
│  │ Data access  (lib/db/*.ts)                                 │  │
│  │   - Drizzle schema + read queries (RLS-filtered)           │  │
│  │   - Mutations invoke SECURITY DEFINER fn_* functions only  │  │
│  └────────────────────────┬───────────────────────────────────┘  │
└────────────────────────────┼─────────────────────────────────────┘
                             │  Postgres wire (pooled, TLS)
┌────────────────────────────▼─────────────────────────────────────┐
│  Supabase Postgres                                               │
│   - RLS policies on every table (defense-in-depth on reads)      │
│   - fn_*  SECURITY DEFINER functions (sole mutation path)        │
│   - audit_event (append-only, app role has NO write access)      │
│   - access_log  (append-only, read trail)                        │
│   - e_signature (append-only, links to audit_event)              │
│   ──────────────────────────────────────────────────────         │
│  Supabase Auth (separate service)                                │
│   - Issues JWT, verified server-side by Next.js middleware       │
│  Supabase Storage                                                │
│   - PDFs, raw run data, storage-temp logs, audit-integrity rpts  │
└──────────────────────────────────────────────────────────────────┘
```

#### 1.1 DB roles (Postgres-level, not human)

| Role | Privileges | Used by |
|---|---|---|
| `app_role` | `SELECT` on clinical tables (RLS-filtered), `EXECUTE` on `fn_*` functions. **No INSERT/UPDATE/DELETE** on clinical or system tables. | The Next.js app at runtime |
| `migrations_role` | DDL only. Schema changes. Not used at runtime. | `drizzle-kit` during deploy |
| `definer_role` | Owns all `SECURITY DEFINER` functions. Only role that can write `audit_event`, `access_log`, `e_signature`. | The fns themselves (transparent to app code) |

A separate (human-only) `admin_role` exists for the rare regulated-maintenance case where a DBA must update or delete from `audit_event` — every such session is logged out-of-band and reviewed.

#### 1.2 Single auth boundary

`lib/auth/getCurrentUser.ts` is the only module that reads the Supabase session. Every server component, server action, and route handler that touches clinical data calls it first. No exceptions.

```ts
type CurrentUser = {
  id:              string;         // app_user.id (UUID), same as Supabase auth.uid
  email:           string;
  displayName:     string;
  role:            'admin' | 'manager' | 'qa_reviewer' | 'coordinator' | 'engineer' | 'viewer';
  assignedStudies: string[];       // study.id[]
  assignedSites:   string[];       // site.id[]
  mfaVerified:     boolean;        // true if this session has completed MFA step
  sessionId:       string;         // for e-sig challenge correlation
};
export async function getCurrentUser(): Promise<CurrentUser>;       // throws on no session
export async function getCurrentUserOrNull(): Promise<CurrentUser | null>;
```

If Supabase Auth is ever swapped, only this file changes.

#### 1.3 Runtime choice

Node runtime (not Edge) for all routes that touch the DB. Edge has Postgres-driver limitations; the standard `pg` connection pool is what Supabase recommends.

---

### 2. Data model

#### 2.1 Cross-cutting columns on every clinical table

```
id                uuid PRIMARY KEY default gen_random_uuid()
created_at        timestamptz NOT NULL default now()
created_by        uuid NOT NULL REFERENCES app_user(id)
updated_at        timestamptz NOT NULL default now()
updated_by        uuid NOT NULL REFERENCES app_user(id)
data_classification text NOT NULL CHECK (data_classification = 'SYNTHETIC')
                    -- locked to one value in this build; DB CHECK prevents writing others
record_version    int  NOT NULL default 1   -- bumped on every UPDATE
deleted_at        timestamptz NULL          -- soft-delete only; physical DELETE revoked
deleted_by        uuid NULL
```

#### 2.2 Entity catalog (final)

**Identity & security**

| Table | Purpose |
|---|---|
| `app_user` | `{id, email, display_name, role, status, created_at}`. `role ∈ user_role_enum`. Reserved `SYSTEM` row for background jobs. |
| `user_study_assignment` | Many-to-many: which users are scoped to which studies. |
| `user_site_assignment` | Many-to-many: which users are scoped to which sites. |
| `operator_competency` | Per-user qualification per instrument model + assay type. `{id, user_id, instrument_model, assay_type, qualified_at, qualified_by, expires_at, training_record_url, status, revoked_at, revoked_by}` + cross-cutting. |

**Study & site**

| Table | Purpose |
|---|---|
| `study` | `{id, code, title, status, current_protocol_version_id, irb_reference, locked_at, locked_by, locked_by_signature_id, closed_at, closed_by, closed_by_signature_id}`. |
| `protocol_version` | `{id, study_id, version, effective_date, irb_approval_ref, document_url, qc_validity_hours int NOT NULL default 24, approved_by_signature_id}`. |
| `site` | `{id, code, name, country, status}`. |
| `study_site` | Activation of a site for a study. `{id, study_id, site_id, activated_at, status}`. |

**Specimens & runs**

| Table | Purpose |
|---|---|
| `specimen` | `{id, specimen_code, study_id, collection_site_id, source_type, collection_method, collected_at, received_at, received_by, storage_temp_log_url, age_bucket, sex_at_birth, stratum_notes, status}`. **No PHI fields.** Status: `collected → in_transit → received → aliquoted → fully_consumed | discarded`. |
| `aliquot` | `{id, specimen_id, aliquot_code, volume_ul, destination (DEVICE_RUN | REFERENCE_LAB | RESERVE | DISCARDED), shipped_to_reference_lab_id, shipped_at, status}`. |
| `specimen_custody_event` | Append-only handoff log. `{id, specimen_id NULL, aliquot_id NULL, occurred_at, event_type (COLLECTED | TRANSFERRED | RECEIVED | STORED | SHIPPED | TESTED | RETURNED | DISCARDED), from_party_label, to_party_label, location_label, temperature_c, performed_by, notes}` + cross-cutting. `CHECK ((specimen_id IS NOT NULL) <> (aliquot_id IS NOT NULL))`. |
| `cartridge_lot` | `{id, lot_number UNIQUE, assay_type, manufactured_at, expiry_date, status (released | quarantined | recalled), released_by, released_by_signature_id, released_at, recalled_by_signature_id, recalled_at}`. |
| `cartridge` | `{id, cartridge_lot_id, serial UNIQUE, status (unused | used | expired | quarantined), used_at, used_in_device_test_run_id UNIQUE}`. Unique enforces single-use. |
| `device_test_run` | `{id, aliquot_id, cartridge_id UNIQUE, instrument_id, operator_user_id, run_type (CLINICAL_SPECIMEN | CONTROL_POSITIVE | CONTROL_NEGATIVE | PROFICIENCY), expected_result, control_panel_id, started_at, completed_at, ct_value numeric, qualitative_result (POSITIVE | NEGATIVE | INVALID | ERROR), error_code, raw_data_url, instrument_firmware_version, batch_label, amended_at, amended_by, amendment_reason, amended_by_signature_id, previous_values_json}`. |
| `reference_lab` | `{id, name, clia_number, accreditation, contact_email, status}`. |
| `reference_lab_result` | `{id, aliquot_id, reference_lab_id, assay_method, assay_method_version, ct_value numeric, qualitative_result, reported_at, received_at, received_by, lab_report_url, entry_method (MANUAL_UI | CSV_UPLOAD), first_entry_user_id, second_entry_user_id, second_entry_at, verified bool, verified_by_signature_id}`. `CHECK (first_entry_user_id <> second_entry_user_id OR second_entry_user_id IS NULL)`. |
| `concordance_record` | Derived; recomputed on input change. `{id, device_test_run_id, reference_lab_result_id, qualitative_agreement bool, category (TP | TN | FP | FN | INDETERMINATE), ct_delta numeric, discordance_review_required bool, reviewer_user_id, reviewed_at, reviewer_notes}`. |

**Instrument fleet**

| Table | Purpose |
|---|---|
| `instrument` | `{id, serial_number UNIQUE, model, firmware_version (current), status (in_inventory | deployed | in_service | out_of_service | decommissioned), deployed_site_id, deployed_at, decommissioned_at, decommissioned_by_signature_id}`. |
| `instrument_event` | Append-only. `{id, instrument_id, event_type (CALIBRATION | MAINTENANCE | FIRMWARE_UPDATE | FAULT | DAILY_QC | DECOMMISSION), event_at, performed_by, qc_passed bool NULL, notes, signature_id}`. |

**Quality (GCP)**

| Table | Purpose |
|---|---|
| `deviation` | `{id, study_id, site_id, aliquot_id NULL, severity, description, root_cause, status (open | under_review | closed), opened_by, opened_at, closed_at, closed_by, closed_by_signature_id}`. |
| `capa` | `{id, related_deviation_id NULL, description, owner_user_id, due_date, status (open | in_progress | closed), opened_at, closed_at, closed_by, closed_by_signature_id, effectiveness_notes}`. |

**Audit, access, signatures (load-bearing)**

| Table | Purpose |
|---|---|
| `audit_event` | Append-only. `{id BIGSERIAL, occurred_at, actor_user_id, action (audit_action_enum), entity_table, entity_id, before_json, after_json, reason_text, signature_id, tx_id (Postgres txid_current), app_version}`. `app_role` has **no** DML; only `fn_emit_audit` writes. Indexed on `(entity_table, entity_id, occurred_at)`. |
| `access_log` | Append-only. `{id BIGSERIAL, occurred_at, actor_user_id, action (READ | LIST | EXPORT), entity_table, entity_id NULL, query_summary jsonb, tx_id}`. EXPORT rows include `{filters, row_count, format}` in `query_summary` — no full ID set, no payload hash. |
| `e_signature` | Append-only. `{id, signed_at, signer_user_id, meaning (approve | review | authorship | witness), record_table, record_id, reauth_method (password | mfa | stub), challenge_id, mfa_method (STUB | TOTP | PUSH | ...), manifestation_text, app_version}`. Manifestation stored verbatim per Part 11 §11.50. |

**Operational**

| Table | Purpose |
|---|---|
| `rate_counter` | `{bucket_key text PRIMARY KEY, count int, expires_at}`. Atomically updated by `fn_rate_check`. App role has EXECUTE-only on fn, no DML on table. |

#### 2.3 Relationships

```
study ──< study_site >── site
   │                       │
   │                       └──< specimen >── aliquot ──< device_test_run >── cartridge ──► cartridge_lot
   │                                  │           │             │
   │                                  │           │             └──► instrument ──< instrument_event
   │                                  │           │                                    (CALIB | MAINT | DAILY_QC | …)
   │                                  │           └─── reference_lab_result ──► reference_lab
   │                                  │
   │                                  └──< specimen_custody_event   (also accepts aliquot_id)
   │
   └──< protocol_version

device_test_run ──┐
                  ├──► concordance_record
reference_lab_result ─┘

operator_competency ──► app_user, precondition checked in fn_create_device_test_run
deviation ─── capa
e_signature referenced by lock / close / release / recall / decommission / amend / approve / revoke columns
audit_event paired with every mutation; access_log paired with every read
```

#### 2.4 Lifecycle states (final)

```
cartridge_lot        : draft → released → recalled                  (release dual-sig; recall single-sig)
cartridge            : unused → used → expired
specimen             : collected → in_transit → received → aliquoted → fully_consumed | discarded
aliquot              : created → in_use → consumed | shipped | discarded
device_test_run      : started → completed | errored | invalid → amended?  (amend dual-sig + reason)
reference_lab_result : draft → pending_second_entry → verified → amended?  (verify by different user + e-sig)
concordance_record   : pending → reviewed                           (review only when discordant)
operator_competency  : active → expired | revoked                   (revoke admin-sig; expiry automatic)
study                : planning → active → locked → closed          (lock + unlock dual-sig; close single-sig admin)
deviation            : open → under_review → closed                 (close qa_reviewer-sig)
capa                 : open → in_progress → closed                  (close qa_reviewer-sig)
instrument           : in_inventory → deployed → in_service ⇄ out_of_service → decommissioned  (decommission dual-sig)
```

#### 2.5 Design choices to flag in code review

1. **No PHI fields.** `subject_code` does not exist; data model is specimen-centric. Prevents accidental real-PHI capture.
2. **`before_json` / `after_json` JSONB on `audit_event`.** Indexed for fast record-history rendering.
3. **`record_version` on every clinical row** — optimistic locking in UPDATE fns.
4. **Soft-delete only.** Physical `DELETE` revoked from `app_role` even via DEFINER fn; only `fn_soft_delete_*` offered.
5. **`tx_id` on `audit_event` and `access_log`.** Postgres `txid_current()` groups rows in same transaction for sequence integrity without a hash chain.
6. **`cartridge.used_in_device_test_run_id` is UNIQUE.** Single-use enforced by DB.
7. **`reference_lab_result` dual-entry** with CHECK constraint and verification e-sig.

---

### 3. Security primitives

#### 3.1 User roles (six)

```
admin        Full system admin + user management. Cannot be sole signer on clinical events.
manager      Study/site oversight. Assigns coordinators/engineers. Cannot close clinical events alone.
qa_reviewer  Countersigner for high-stakes events (lock, close, verify, amend, release).
             Separated from coordinator by design — Part 11 dual-control.
coordinator  Day-to-day study work: register specimens, aliquot, custody, run tests,
             enter reference results (1st entry), open deviations.
engineer     Instrument lifecycle: calibrate, maintain, decommission.
viewer       Read-only. Monitors, auditors, sponsors.
```

#### 3.2 Role × action matrix

Legend: ✓ allowed · ✗ forbidden · ⚐ requires e-sig · §§ requires dual-control (two different signers).

| Action | admin | manager | qa_reviewer | coordinator | engineer | viewer |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Manage users / assign roles | ⚐ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Assign user to study/site | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Create study / protocol version | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Approve protocol version | ⚐ | ✗ | ⚐ §§ | ✗ | ✗ | ✗ |
| Activate site for study | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Register specimen / create aliquot | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| Log custody event | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ |
| Run device test (clinical) | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ |
| Run device test (control / proficiency) | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ |
| Amend device test result | ✗ | ✗ | ⚐ | ⚐ §§ | ✗ | ✗ |
| Enter reference lab result (1st entry) | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| Enter reference lab result (2nd entry, different user) | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ |
| Verify reference lab result | ✗ | ✗ | ⚐ | ✗ | ✗ | ✗ |
| Review discordant concordance | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ |
| Release cartridge lot | ⚐ §§ | ✗ | ⚐ §§ | ✗ | ✗ | ✗ |
| Recall cartridge lot | ⚐ | ✗ | ⚐ | ✗ | ✗ | ✗ |
| Calibrate / log instrument event | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ |
| Decommission instrument | ✗ | ✗ | ⚐ | ✗ | ⚐ §§ | ✗ |
| Issue operator competency | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Revoke operator competency | ⚐ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Open / edit deviation | ✗ | ✓ | ✓ | ✓ | ✓ | ✗ |
| Close deviation | ✗ | ✗ | ⚐ | ✗ | ✗ | ✗ |
| Open / edit CAPA | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Close CAPA | ✗ | ✗ | ⚐ | ✗ | ✗ | ✗ |
| Lock study | ⚐ §§ | ✗ | ⚐ §§ | ✗ | ✗ | ✗ |
| Unlock study | ⚐ §§ | ✗ | ⚐ §§ | ✗ | ✗ | ✗ |
| Close study | ⚐ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Read clinical data (scoped to assignments) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Export records / audit | ✓ | ✓ | ✓ | ✗ | ✗ | ✓ |
| View full audit_event detail | ✓ | ✓ | ✓ | (own actions only) | (own actions only) | ✓ |

Every action enforced at three layers: service-layer RBAC → RLS (reads) → DEFINER fn re-validation (mutations).

#### 3.3 RLS policy patterns

**A — Study-scoped read** (applied to `specimen`, `aliquot`, `device_test_run`, `reference_lab_result`, `concordance_record`, etc.):
```sql
CREATE POLICY rls_specimen_read ON specimen
  FOR SELECT
  USING (
    auth.jwt() ->> 'role' IN ('admin','manager','qa_reviewer','viewer')
    OR study_id::text = ANY (
      SELECT jsonb_array_elements_text(auth.jwt() -> 'assigned_studies')
    )
  );
```

**B — Site-scoped read** (applied to `site`, `study_site`, `instrument`): same pattern, `site_id` vs `assigned_sites`.

**C — System tables** (`audit_event`, `access_log`, `e_signature`):
SELECT policy restricts to scope of related entity; **no INSERT/UPDATE/DELETE policy at all** for `app_role` — revoked at grant level. Only `definer_role` writes via the fns.

**Hardening:** RLS is on for every table. Lookup tables that need to be world-readable get an explicit permissive policy, never an implicit pass.

#### 3.4 E-signature flow

```
1. UI POSTs the action with reason_text + (optional) draft.
2. Service layer:
     a. assert role+scope
     b. detect this action requires sig (decorator/metadata on the service method)
     c. return SigRequiredError with { challengeId, requires: { reauth: 'password'|'mfa',
                                                                countersigner_role?: 'qa_reviewer' } }
3. UI shows e-sig modal:
     - displays manifestation_text verbatim
     - prompts password OR MFA challenge
     - if dual-control: routes to second-user URL with challengeId
4. Client POSTs challenge response → /api/esig/complete:
     - server re-verifies credential (fresh, not session-based) via Supabase Auth
     - opens DB transaction
     - inserts e_signature row via fn_emit_signature
     - if dual-control and still needs countersigner: tx ends; status=pending_countersign
     - when all signers complete: calls the action's DEFINER fn passing signature_id(s).
       That fn re-verifies signatures exist, are fresh (< 5 min old), belong to required
       roles, and that actor ≠ countersigner. Then performs mutation + audit atomically.
     - commit. Returns final state to UI.
```

`manifestation_text` is stored verbatim in `e_signature.manifestation_text` per Part 11 §11.50.

Dual-control rule: `actor_user_id ≠ countersigner_user_id`. Enforced both in service layer and in the DEFINER fn (defense-in-depth).

#### 3.5 Session policy (Part 11 §11.300)

| Control | Setting |
|---|---|
| Idle session timeout | 15 minutes |
| Absolute session lifetime | 8 hours |
| Failed login lockout | 5 attempts → 15 min lockout, escalating thereafter |
| MFA | **Required for every role.** Stubbed for now (see §3.6); real provider required in production. |
| Password policy | Min 12 chars, Supabase complexity defaults, no reuse of last 5, rotation every 180 days |
| Re-auth before e-sig | Always (separate from session — fresh credential check, < 5 min validity) |
| Auto-logoff on tab close | Yes (session cookie is `Session`, not `Persistent`, unless "remember me" is explicitly set) |

#### 3.6 Stubbed MFA

- `MfaProvider` interface: `issueChallenge(userId)` → `{challengeId, expiresAt}`; `verifyChallenge(challengeId, code)` → `{ok, mfa_method}`.
- **StubMfaProvider** generates a 6-digit code, logs it via the structured logger, surfaces it at `/dev/mfa-codes` (only mounted when `NODE_ENV !== 'production'`).
- Every `e_signature` row and session-promotion event records `mfa_method = 'STUB' | 'TOTP' | 'PUSH' | ...`. Stub-era records identifiable on swap.
- **Production boot guard:** if `NODE_ENV='production'` and `MFA_PROVIDER='stub'` (or `ALLOW_STUB_MFA='true'`), the app refuses to start.

---

### 4. Audit + access log mechanics

#### 4.1 The single rule

> Every mutation to a clinical table writes exactly one paired `audit_event` row in the same Postgres transaction. The DB enforces this — not the application.

#### 4.2 DEFINER function pattern (canonical example)

```sql
CREATE OR REPLACE FUNCTION fn_create_specimen(
    p_actor_user_id  uuid,
    p_payload        jsonb,
    p_reason         text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = clinical, pg_temp
AS $$
DECLARE
    v_new_id   uuid;
    v_after    jsonb;
BEGIN
    PERFORM fn_assert_role_can(p_actor_user_id, 'CREATE_SPECIMEN', p_payload);
    PERFORM fn_validate_specimen_payload(p_payload);
    PERFORM fn_assert_not_locked((p_payload->>'study_id')::uuid);

    INSERT INTO specimen (...) VALUES (...)
    RETURNING id, to_jsonb(specimen.*) INTO v_new_id, v_after;

    PERFORM fn_emit_audit(
        p_actor_user_id, 'CREATE', 'specimen', v_new_id,
        NULL, v_after, p_reason, NULL
    );
    RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION fn_create_specimen FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION fn_create_specimen TO app_role;
```

#### 4.3 `fn_emit_audit`

```sql
CREATE OR REPLACE FUNCTION fn_emit_audit(
    p_actor uuid, p_action audit_action_enum,
    p_entity_table text, p_entity_id uuid,
    p_before jsonb, p_after jsonb,
    p_reason text, p_signature_id uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = clinical, pg_temp
AS $$
BEGIN
    IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
        RAISE EXCEPTION 'reason required' USING ERRCODE='P0001';
    END IF;
    INSERT INTO audit_event (
        occurred_at, actor_user_id, action,
        entity_table, entity_id,
        before_json, after_json, reason_text,
        signature_id, tx_id, app_version
    ) VALUES (
        clock_timestamp(), p_actor, p_action,
        p_entity_table, p_entity_id,
        p_before, p_after, p_reason,
        p_signature_id, txid_current(),
        current_setting('app.version', true)
    );
END; $$;

REVOKE ALL ON FUNCTION fn_emit_audit FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_emit_audit TO definer_role;  -- NOT app_role
```

App role cannot call `fn_emit_audit` directly. Only other DEFINER fns (running as `definer_role`) can.

#### 4.4 Tamper-evidence mechanisms

| Mechanism | Protects against |
|---|---|
| `app_role` has no DML on `audit_event` | App-layer bug, route-handler bypass |
| `definer_role` owns the table; UPDATE/DELETE revoked except for human `admin_role` | DBA mistakes, future devs adding UPDATE |
| `tx_id` (txid_current) on every row | Reordering / forgeries via injection |
| `audit_event.id` is BIGSERIAL | Gap detection on inspection |
| Daily integrity job writes signed summary to write-once Storage bucket | Late tampering / deletion after the fact |

Not in scope (over-engineering for synthetic data): HMAC per row, hash chain, blockchain, write-once-storage on every audit row. Flagged in `11-GAP-ASSESSMENT.md` for the future regulated system.

#### 4.5 Access log mechanics

```sql
fn_log_access(p_actor, p_action, p_entity_table, p_entity_id, p_query_summary jsonb)
   → access_log(occurred_at, actor_user_id, action, entity_table,
                entity_id, query_summary, tx_id)
```

- `action ∈ {READ, LIST, EXPORT}`. LIST writes one row per page-load (not per item); `query_summary` captures filters.
- Called from the **service layer's read methods**, not from DEFINER fns.
- EXPORT `query_summary` = `{filters, row_count, format}`. No ID set, no hash.

#### 4.6 Service-layer responsibility

```ts
// lib/services/specimen.ts
export async function createSpecimen(payload: SpecimenPayload, reason: string) {
  const user = await getCurrentUser();
  assertRoleCan(user, 'CREATE_SPECIMEN', payload);
  const [{ id }] = await db.execute<{ id: string }>(sql`
    select fn_create_specimen(${user.id}::uuid, ${payload}::jsonb, ${reason}::text) as id
  `);
  // No direct audit write — DEFINER fn handled it.
  return { id };
}
```

Service layer never writes to `audit_event` directly. Pattern: if your service method is mutating clinical data, you are calling exactly one `fn_*` function, and that function is doing the audit for you.

#### 4.7 Failure modes

| Failure | Outcome |
|---|---|
| DEFINER fn raises before insert (role check fails) | Tx rolls back. Service throws `ForbiddenError`. |
| DEFINER fn inserts data but `fn_emit_audit` raises | Whole tx rolls back. No data, no audit. Caller sees `InternalError`. Monitored. |
| App-role bypasses service and tries `INSERT INTO specimen` directly | Postgres denies (no GRANT). Postgres error log captures. |
| Someone tries `DELETE FROM audit_event` via app_role | Postgres denies. |
| `fn_emit_audit` called with NULL reason | Validation raises. Whole tx rolls back. |
| Two concurrent updates on same record | `record_version` mismatch → `StaleVersionError`. Stale write rejected. |

---

### 5. Workflows

#### 5.1 Study lifecycle

```
[planning] ──create──► [active]
                          │
                          ├─lock──► [locked]      gate: qa_reviewer ⚐ §§ admin
                          │                       fn: fn_lock_study(study_id, reason, sig_a, sig_b)
                          │                       audits: STUDY_LOCK
                          │            ◄──unlock──┤  gate: qa_reviewer ⚐ §§ admin
                          │                       fn: fn_unlock_study(...)
                          │                       audits: STUDY_UNLOCK
                          └─close──► [closed]      gate: admin ⚐
                                                  fn: fn_close_study(...)
                                                  audits: STUDY_CLOSE
```

While `locked`, every clinical-mutation fn raises `STUDY_LOCKED_VIOLATION` via `fn_assert_not_locked(study_id)`. Bouncer is called by every clinical-mutation fn.

#### 5.2 Specimen → run → result → concordance (happy path)

```
register specimen  →  create aliquot(s)  →  custody  →  run device test  →  enter ref result (1st)
                                                                                       ↓
                                                                          another user re-enters (2nd)
                                                                                       ↓
                                                                              verify (qa_reviewer ⚐)
                                                                                       ↓
                                                                       concordance_record auto-built
                                                                                       ↓
                                                                 if discordant → qa_reviewer reviews (no sig)
```

Key gates:
- `fn_create_device_test_run` checks: operator_competency active + matches instrument model + assay; cartridge unused; aliquot.destination=DEVICE_RUN; study not locked; most recent passing DAILY_QC < `protocol_version.qc_validity_hours` ago. All in fn, before insert. Atomic with `RUN_CREATE` audit.
- Reference lab result verification requires `first_entry_user_id ≠ second_entry_user_id` (DB CHECK + fn re-check). Verification is the e-sig moment.
- `fn_recompute_concordance(run_id, ref_id)` runs after either side updates. Stored, not derived-on-read.

#### 5.3 Result amendment

```
device_test_run [completed] ──amend──► [amended]
    gate: coordinator (originator) ⚐ §§ qa_reviewer
    fn: fn_amend_run(run_id, new_values, reason, sig_originator, sig_qa)
    audits: RUN_AMEND  (before_json=old, after_json=new, reason mandatory, sig)
```

Original never deleted. `amended_at`, `amended_by`, `amendment_reason`, `previous_values_json` preserved on the row. ALCOA "Original" property maintained.

#### 5.4 Cartridge lot lifecycle

```
[draft] ──release──► [released]   gate: admin ⚐ §§ qa_reviewer
                       │
                       └─recall──► [recalled]   gate: admin OR qa_reviewer ⚐
                                                fn: fn_recall_cartridge_lot(lot_id, reason, sig)
                                                audits: LOT_RECALL
                                                side effect: bulk-quarantine all unused cartridges
                                                             in lot — single tx, one audit row per cartridge
```

Recall is intentionally fast and unilateral. Release is intentionally slow and dual-controlled.

#### 5.5 Deviation → CAPA

```
deviation:  open → under_review → closed   gate: qa_reviewer ⚐
capa:       open → in_progress → closed    gate: qa_reviewer ⚐
```

A CAPA can be linked to a deviation (`capa.related_deviation_id`). A deviation can close without a CAPA; service layer warns originator first.

#### 5.6 Instrument lifecycle

```
[in_inventory] → [deployed] → [in_service] ⇄ [out_of_service] → [decommissioned]
                                                                gate: engineer ⚐ §§ qa_reviewer
```

Daily QC required before any run: gate in `fn_create_device_test_run` checks most recent DAILY_QC `instrument_event` with `qc_passed=true` is within the protocol's `qc_validity_hours`.

#### 5.7 Operator competency

```
Issue:  fn_issue_competency(user_id, instrument_model, assay_type,
                            expires_at, training_record_url)
        gate: manager ✓ (no sig per matrix)
        audits: COMPETENCY_ISSUE

Revoke: fn_revoke_competency(competency_id, reason, sig_admin)
        gate: admin ⚐
        audits: COMPETENCY_REVOKE

Auto-expire: nightly job (SYSTEM actor) sets status='expired' where
             expires_at < now() and status='active'.
             Writes audit COMPETENCY_AUTO_EXPIRE.
```

#### 5.8 The SYSTEM actor

A reserved `app_user` row: `role='system'` (flagged separately from the user_role enum), `email='system@internal'`, `status='locked'` (no auth record exists in Supabase, cannot log in). All background jobs invoke service methods passing this user id. Audit trail stays attributable.

---

### 6. API / route surface

#### 6.1 App Router structure

```
app/
  layout.tsx, page.tsx                       ← dashboard scoped to user
  login/, mfa/                               ← Supabase auth + MFA
  esig/[challengeId]/                        ← in-context e-sig modal route
  esig/countersign/[challengeId]/            ← qa_reviewer countersign entry

  (clinical)/                                ← route group; layout enforces auth + clinical access
    studies/{,[studyId]/{sites,protocol-versions,specimens,runs,results,
              concordance,deviations,capas,audit,actions/lock}}/page.tsx
    specimens/[specimenId]/{,custody,aliquots}/page.tsx
    runs/[runId]/{,amend}/page.tsx
    ref-lab-results/[resultId]/{,second-entry}/page.tsx
    cartridge-lots/{,[lotId]}/page.tsx
    instruments/{,[instrumentId]/{,qc,decommission}}/page.tsx

  (admin)/                                   ← route group; layout requires admin
    users/, competencies/, reference-labs/, audit/, integrity-reports/page.tsx

  api/
    auth/callback/route.ts
    mfa/{challenge,verify}/route.ts
    esig/complete/route.ts
    files/[bucket]/[path]/route.ts           ← signed-URL proxy
    export/[entity]/route.ts                 ← CSV/PDF export + EXPORT audit
    health/route.ts

middleware.ts                                ← session verify, MFA gate, admin gate, request-id
```

#### 6.2 Mutation = Server Action; read = Server Component

Reads are Server Components calling the service layer inline. Mutations are Server Actions in the same route. No `/api/specimens` JSON endpoint exists.

#### 6.3 Route Handlers (the few JSON endpoints)

| Route | Why |
|---|---|
| `POST /api/mfa/challenge` | MFA modal POST/response cycle |
| `POST /api/mfa/verify` | Needs clear error shape for "wrong code" |
| `POST /api/esig/complete` | Modal state machine; may complete or countersign |
| `GET /api/files/[bucket]/[path]` | Signed-URL proxy; verifies user can read parent record |
| `GET /api/export/[entity]` | CSV/PDF stream + EXPORT audit row |
| `GET /api/health` | Vercel/uptime monitoring; no auth |
| `POST /api/auth/callback` | Supabase Auth callback |

#### 6.4 Middleware

Verifies Supabase session → redirects to `/login` if absent. MFA-gates routes that require MFA. Admin-gates `(admin)` group. Stamps `x-request-id` for log correlation. Coarse gating only; clinical scope checks live in the service layer.

#### 6.5 Error response shape

```json
{
  "error": {
    "code": "FORBIDDEN" | "VALIDATION" | "STUDY_LOCKED" | "STALE_VERSION"
          | "SIG_REQUIRED" | "SIG_INVALID" | "COMPETENCY_REQUIRED"
          | "RATE_LIMITED" | "INTERNAL",
    "message": "Human-readable summary",
    "details": { ... },
    "requestId": "uuid"
  }
}
```

Same code thrown as typed `AppError` subclasses for Server Actions.

#### 6.6 Rate limiting

Postgres counter table + `fn_rate_check(bucket_key, limit, window_seconds)`. Per-user limits:
- `/api/mfa/verify`: 5/min
- `/api/esig/complete`: 10/min
- `/api/export/[entity]`: 5/min
- Server Actions: no extra limit beyond middleware gates

Hourly cleanup job purges expired rows.

---

### 7. Repo layout, QMS placeholders, README

#### 7.1 Top-level layout

```
/
├── CLAUDE.md, README.md, plan.md, package.json, pnpm-lock.yaml
├── next.config.mjs, middleware.ts, drizzle.config.ts, tsconfig.json, .env.example
│
├── app/                     ← Next.js App Router (§6.1)
├── components/              ← React (presentational); subfolders: ui/, audit/, esig/, ...
│
├── lib/
│   ├── auth/                ← getCurrentUser, session helpers
│   ├── mfa/                 ← MfaProvider interface + StubMfaProvider
│   ├── services/            ← business logic, one file per entity-family
│   ├── db/                  ← Drizzle client (app_role), schema, enums, types
│   ├── errors.ts            ← typed error classes
│   ├── logging.ts           ← structured logger, request-id propagation
│   └── classification.ts    ← dataClassification helpers
│
├── supabase/
│   ├── migrations/          ← raw SQL files, numbered, forward-only
│   │   ├── 0000_init_schema.sql
│   │   ├── 0001_roles_and_grants.sql       ← app_role, definer_role, migrations_role
│   │   ├── 0002_rls_policies.sql
│   │   ├── 0003_definer_functions.sql
│   │   └── ...
│   ├── seed.sql             ← synthetic seed (data_classification='SYNTHETIC')
│   └── README.md
│
├── scripts/
│   ├── verify-grants.ts     ← CI: asserts app_role has NO DML on clinical/system tables
│   ├── audit-integrity.ts   ← daily integrity job; writes signed summary to Storage
│   └── seed-dev.ts
│
├── tests/
│   ├── unit/                ← service layer w/ mocked DB
│   ├── integration/         ← service layer + ephemeral Postgres
│   ├── rls/                 ← assert each RLS policy denies/allows correctly
│   ├── definer/             ← assert fn_* enforces role + sig + audit
│   └── e2e/                 ← Playwright; full flows incl. e-sig
│
├── docs/
│   ├── qms/                 ← §7.2
│   └── superpowers/specs/
│       └── 2026-05-18-clinical-pilot-ops-console-design.md  ← Rule 7 copy
│
└── .github/workflows/
    ├── ci.yml               ← typecheck, lint, unit, integration, rls, verify-grants
    └── deploy.yml           ← Vercel deploy; runs migrations first
```

#### 7.2 `/docs/qms/` placeholders

```
docs/qms/
├── 00-README.md                       ← what this folder is, what it isn't, who fills it
├── 01-URS-user-requirements.md        ← cross-refs plan.md §5 (workflows)
├── 02-FRS-functional-requirements.md  ← cross-refs plan.md §3, §4, §6
├── 03-SDS-software-design-spec.md     ← cross-refs plan.md §1, §2
├── 04-RISK-FILE.md                    ← ISO 14971 hazard table template
├── 05-TRACEABILITY-MATRIX.md          ← URS → FRS → SDS → tests
├── 06-VALIDATION-PLAN.md              ← IQ/OQ/PQ stub
├── 07-TEST-CASES/                     ← folder; one file per protocol
│   ├── README.md
│   └── EXAMPLE-TC-001-mfa-stub-vs-real.md
├── 08-CHANGE-CONTROL.md               ← git workflow + commit conventions + plan.md append rule
├── 09-TRAINING-LOG.md                 ← template table
├── 10-PERIODIC-REVIEW.md              ← cadence and procedure
└── 11-GAP-ASSESSMENT.md               ← honest gap enumeration — see §0
```

Each file is real markdown (not empty), with section headings, cross-refs to `plan.md`, and explicit "TBD by qualified personnel" markers for actual validation evidence.

#### 7.3 README header (REGULATORY NOTICE)

The README opens with the boxed regulatory notice (synthetic-only, what's required before real data, production-boot guards). Full text in the README itself.

#### 7.4 Repo conventions

| Concern | Convention |
|---|---|
| Migrations | One SQL file per change, numbered, forward-only |
| Schema changes touching audit/sig/RLS | Require `docs/qms/` cross-ref in PR; CI script `check-qms-refs.ts` enforces |
| Naming | `fn_*` (DEFINER fns), `rls_*` (policies), `enum_*` (Postgres enum types) |
| Branching | `main` protected; feature branches → PR → human review (Rule 1) → squash with `Feature: …` commit |
| Secrets | Vercel env vars only; `.env.example` lists names + comments; gitleaks in CI |
| Versioning | App version = git short-SHA; surfaced in `/api/health` and on every audit row |

---

### 8. Error handling · testing · deployment · observability

#### 8.1 Errors

Typed hierarchy in `lib/errors.ts`:
```ts
class AppError extends Error { code: string; httpStatus: number; }
class ForbiddenError      extends AppError  // 403  FORBIDDEN
class ValidationError     extends AppError  // 400  VALIDATION              + field-level
class StudyLockedError    extends AppError  // 409  STUDY_LOCKED
class StaleVersionError   extends AppError  // 409  STALE_VERSION
class SigRequiredError    extends AppError  // 428  SIG_REQUIRED             + challengeId
class SigInvalidError     extends AppError  // 401  SIG_INVALID
class CompetencyError     extends AppError  // 422  COMPETENCY_REQUIRED
class RateLimitedError    extends AppError  // 429  RATE_LIMITED             + retry_after
class InternalError       extends AppError  // 500  INTERNAL                 (scrubbed in prod)
```

DB-side raises use specific SQLSTATEs; `lib/db/errors.ts` maps to typed errors. Server Action errors caught by `error.tsx` boundary; Route Handler errors return the canonical JSON shape (§6.5). Per CLAUDE.md Rule 4: never silently swallow — re-throw as `InternalError` when unknown.

#### 8.2 Testing strategy

| Layer | Tool | Proves |
|---|---|---|
| Unit | Vitest | Pure fns, service-layer with mocked DB |
| Integration | Vitest + Testcontainers Postgres | Service + real DB + DEFINER + RLS |
| RLS | Vitest, JWT-impersonated roles | Each policy denies/allows correctly per role; **denials raise, never return empty** |
| DEFINER | Vitest, `db.execute` with synthetic JWT | Role check enforced; audit emitted; e-sig required where applicable; rollback on partial failure |
| Grant verification | `scripts/verify-grants.ts` (CI) | `app_role` has no DML on `audit_event`/`access_log`/`e_signature`/clinical tables. Deploy aborts if drifted. |
| E2E | Playwright | Login → MFA → register → aliquot → custody → run → ref entry × 2 → review concordance |
| Audit integrity | Nightly + CI | Mutation count per table = audit row count per table for last 24h |

Coverage targets: 90%+ on `lib/services/*`, 100% on `lib/auth/*` and `lib/errors.ts`. Coverage is a floor — RLS/DEFINER tests are what actually matter.

All test fixtures synthetic-by-construction (DB CHECK rejects anything else).

#### 8.3 Deployment

```
PR open ──CI──► typecheck · lint · unit · integration · rls · definer · verify-grants
                                                            ▼ all green
                                            preview deploy on Vercel
                                            (separate Supabase project: "preview")
                                                            ▼ merge to main
                                            production deploy on Vercel
                                                            ▼
                            1. scripts/run-migrations.ts as migrations_role
                            2. scripts/verify-grants.ts re-runs against prod DB; abort on drift
                            3. Vercel cuts over
                            4. /api/health smoke check
                            5. Build SHA tagged in Supabase metadata
```

Environments: `local` (Supabase local + stub MFA), `preview` (Vercel preview + stub MFA), `production` (real MFA required; boot fails otherwise).

Env vars (all via Vercel, encrypted):
```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY         (migration runner only)
DATABASE_URL_APP                  (app_role)
DATABASE_URL_MIGRATIONS           (migrations_role, deploy env only)
MFA_PROVIDER                      ('stub' | 'totp' | ...)
ALLOW_STUB_MFA                    (honored only when NODE_ENV !== 'production')
APP_VERSION                       (git SHA, build-injected)
ERROR_TRACKER_DSN
```

Boot-time invariants (`lib/boot/assert-env.ts`):
- `NODE_ENV='production'` + `MFA_PROVIDER='stub'` → throw
- `NODE_ENV='production'` + `ALLOW_STUB_MFA='true'` → throw
- Missing `DATABASE_URL_APP` → throw
- `DATABASE_URL_APP` resolves to `migrations_role` → throw (wrong credential)

#### 8.4 Observability

| Concern | Tool |
|---|---|
| Structured logs | JSON to stdout (Vercel ingests); every line carries `requestId`, `userId`, `route`, `app_version`; no PII |
| Error tracking | Sentry or equivalent; stack traces in dev/preview, scrubbed in prod |
| Metrics | Vercel Analytics + Supabase Dashboard |
| Audit integrity report | `scripts/audit-integrity.ts` nightly via Vercel Cron → signed JSON to write-once Storage bucket `audit-reports/YYYY-MM-DD.json` |
| Alerting | Audit mismatch → page; verify-grants failure → page; repeated `/api/health` failure → page; error rate above baseline → notify |
| Retention | Supabase Pro PITR (7-day default; bump to 30 in prod); audit reports retained indefinitely in Storage |

#### 8.5 Performance non-goals

- No request-rate target beyond ~50 concurrent internal users.
- No CDN strategy for content (Vercel handles).
- No read-replica setup. Future-spec problem if it becomes one.
- No N+1 crusade ahead of profiling.

---

### Open items / explicit "not in this spec"

- Real PHI handling, de-identification, external data ingest.
- HL7/FHIR, LIS/LIMS integration.
- Direct instrument telemetry / device-to-cloud.
- Sponsor portal, external user access.
- Completed 21 CFR Part 11 validation evidence (QMS docs are scaffolds).
- Independent SOC 2 / ISO 27001 attestation for this app.
- Production deployment with stub MFA (refused by boot guard).

### Next step

This is the design spec. The implementation plan (step-by-step build order, file-by-file tasks, milestone gates) is the next deliverable and lives in its own appended section once approved.

---

## 2026-05-19 — Spec amendments (Rev 1: review findings)

**Status:** draft (awaiting user review)
**Supersedes:** specific lines in the 2026-05-18 section as noted below. Where this section and the 2026-05-18 section disagree, **this section wins**.
**Source:** consolidated findings from a two-agent critical review (Reviewer #1 + Auditor #2). Finding IDs (`C-*`, `H-*`, `M-*`, `L-*`, `SC-*`, `LD-*`, `New-*`) preserved for traceability.
**Method:** each amendment cites the original-section anchor it supersedes by section number and quoted text, not line number, since line numbers drift on append. Where a finding is "no change to spec, document the gap", the amendment redirects to `docs/qms/11-GAP-ASSESSMENT.md`.

### How to read this section with the original

1. Read § 0 of the 2026-05-18 section for scope.
2. Read the rest of 2026-05-18 § 1–8 with these amendments applied. If the original says X and Rev 1 says Y, Y is the spec.
3. The locked-decision table (§ 0.2) is extended at the end of this section with three new decisions D-23 through D-25.

---

### Rev 1 § A — CRITICAL amendments

#### A-C-1. RLS reads from `auth.uid()`, not from JWT custom claims  *(finding C-1)*

Supersedes 2026-05-18 § 3.3 pattern A and B (the `auth.jwt() ->> 'role'` / `auth.jwt() -> 'assigned_studies'` formulations) AND § 1.2 `CurrentUser.assignedStudies` as JWT-sourced.

- The Supabase JWT `role` claim is reserved (`anon` / `authenticated` / `service_role`) and MUST NOT be reused for the app's six-role enum.
- RLS policies authoritatively read role and scope from `app_user` / `user_study_assignment` / `user_site_assignment` joined on `auth.uid()`. JWTs carry no domain claims in Rev 1.
- `getCurrentUser()` (§ 1.2) loads role + assignments from the DB on every request (cheap; covered by the connection-pool latency budget). The shape of `CurrentUser` is unchanged; only its source changes.
- Canonical Rev 1 pattern A (study-scoped read):

```sql
CREATE POLICY rls_specimen_read ON specimen
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
        FROM app_user u
        LEFT JOIN user_study_assignment a
          ON a.user_id = u.id AND a.study_id = specimen.study_id
       WHERE u.id = auth.uid()
         AND u.status = 'active'
         AND (
               u.role IN ('admin','manager','qa_reviewer','viewer')
            OR a.user_id IS NOT NULL
         )
    )
  );
```

- Pattern B (site-scoped) and pattern C (system tables) follow the same join-on-`auth.uid()` shape.
- Custom-access-token hooks are **not** introduced in Rev 1. If a future revision adds them as a performance optimization, they must mirror the DB join (cache, not authority) and re-issue on assignment change.

#### A-C-2. Per-request JWT propagation into pooled `app_role` connection  *(finding C-2)*

Supersedes 2026-05-18 § 1.1 (the unqualified "pooled" line for `app_role`) and § 4.6 (the service-layer `db.execute` example).

- The app's Postgres connection runs as `app_role`. At the start of every request that touches clinical data, the service-layer DB wrapper (`lib/db/withRequest.ts`, new file) opens a transaction and issues:

```sql
SET LOCAL request.jwt.claims = '{"sub":"<auth.uid>","role":"authenticated"}';
SET LOCAL app.environment   = '<production|preview|local>';
SET LOCAL app.request_id    = '<x-request-id>';
```

before any other statement. This is what makes `auth.uid()` non-NULL inside RLS and DEFINER fns.

- All Drizzle calls in a single request share that transaction. Connection-pool affinity is per-request, not cross-request.
- If `getCurrentUser()` returns null, the wrapper opens an anon transaction (`sub` omitted) and no clinical query may run. Enforced by service-layer guard, not RLS.
- Test gate: a new `tests/integration/jwt-propagation.test.ts` asserts that omitting the `SET LOCAL` line causes every clinical SELECT to return zero rows under RLS.

#### A-C-3. DB CHECK on `e_signature.mfa_method` keyed on env GUC  *(finding C-3, downgraded to HIGH by Auditor #2)*

Supersedes 2026-05-18 § 2.2 (`e_signature.mfa_method`) and § 3.6.

- Add DB CHECK:

```sql
ALTER TABLE e_signature
  ADD CONSTRAINT chk_no_stub_sig_in_prod
  CHECK ( mfa_method <> 'STUB'
          OR current_setting('app.environment', true) <> 'production' );
```

- The boot wrapper (per A-C-2) always sets `app.environment`. If the GUC is missing, the CHECK evaluates to NULL (treated as TRUE in CHECK) — to harden, the DEFINER `fn_emit_signature` raises if `current_setting('app.environment', true)` is NULL or empty.
- Boot guard in § 3.6 remains; this CHECK is defense-in-depth.

#### A-C-4. `fn_assert_signature_valid` and signature replay prevention  *(finding C-4 + part of New-1)*

Supersedes 2026-05-18 § 3.4 (the English narration of "fn re-verifies signatures exist, are fresh") and § 4.3 (`fn_emit_audit` which accepts `p_signature_id` without validation).

- New DEFINER fn `fn_assert_signature_valid(p_signature_id, p_required_signer, p_required_role, p_required_meaning, p_record_table, p_record_id, p_max_age interval)` checks: existence, signer match, role-at-time match (using snapshotted role per C-M-2), meaning match, record binding (`record_table` + `record_id`), freshness (default `interval '5 minutes'`), AND that no prior `audit_event` row already references this `signature_id`.
- Replay prevention: `fn_assert_signature_valid` raises if any `audit_event` row already has `signature_id = p_signature_id`. A signature binds to exactly one action.
- Every DEFINER fn that accepts a signature parameter (lock, close, release, recall, decommission, amend, approve, revoke, verify) calls `fn_assert_signature_valid` per signature before any mutation. The canonical example in § 4.2 is extended accordingly (see also B-H-2).

---

### Rev 1 § B — HIGH amendments

#### B-New-1. `audit_action_enum` defined  *(finding New-1; precondition for A-C-4 and H-2)*

Supersedes 2026-05-18 § 2.2 `audit_event.action (audit_action_enum)` (the type was referenced but never defined) and § 4.3 (same).

```sql
CREATE TYPE audit_action_enum AS ENUM (
  'CREATE','UPDATE','SOFT_DELETE',
  'CUSTODY_EVENT',
  'RUN_CREATE','RUN_AMEND',
  'REF_RESULT_ENTRY_1','REF_RESULT_ENTRY_2','REF_RESULT_VERIFY',
  'CONCORDANCE_RECOMPUTE','CONCORDANCE_REVIEW',
  'LOT_RELEASE','LOT_RECALL',
  'INSTRUMENT_EVENT','INSTRUMENT_DECOMMISSION',
  'COMPETENCY_ISSUE','COMPETENCY_REVOKE','COMPETENCY_AUTO_EXPIRE',
  'DEVIATION_OPEN','DEVIATION_CLOSE',
  'CAPA_OPEN','CAPA_CLOSE','CAPA_OWNER_TRANSFER',
  'STUDY_LOCK','STUDY_UNLOCK','STUDY_CLOSE',
  'PROTOCOL_VERSION_APPROVE',
  'USER_ROLE_CHANGE','USER_STUDY_ASSIGN','USER_SITE_ASSIGN',
  'EXPORT'
);

CREATE TYPE sig_meaning_enum AS ENUM (
  'approve','review','authorship','witness','release','recall','decommission'
);
```

A reference table `audit_action_signature_requirement (action audit_action_enum PRIMARY KEY, required_sig_count int CHECK (required_sig_count IN (0,1,2)), required_meaning sig_meaning_enum NULL)` is checked in `fn_emit_audit` (see B-H-2). Populated in the same migration that defines the enum.

#### B-H-1. Reference-lab result verifier ≠ either entry user  *(finding H-1)*

Supersedes 2026-05-18 § 2.2 `reference_lab_result` CHECK constraint and § 5.2 verification step.

- Schema CHECK extended:

```sql
ALTER TABLE reference_lab_result
  ADD CONSTRAINT chk_verifier_distinct
  CHECK ( verified = FALSE
          OR verified_by_signature_id IS NOT NULL );
```

- The CHECK alone cannot reach `e_signature.signer_user_id`. The hard constraint lives in `fn_verify_reference_lab_result`, which calls `fn_assert_signature_valid` (A-C-4) and then additionally asserts the signer is different from both `first_entry_user_id` and `second_entry_user_id`; otherwise raises `verifier_must_differ_from_entrants`.

#### B-H-2. `fn_emit_audit` enforces sig requirement from action  *(finding H-2, depends on B-New-1)*

Supersedes 2026-05-18 § 4.3 (`fn_emit_audit` body).

- After the reason check, look up `(required_sig_count, required_meaning)` from `audit_action_signature_requirement` for `p_action`. If the row is missing, raise `unmapped_audit_action`. If `required_sig_count >= 1` AND `p_signature_id` IS NULL, raise `signature_required_for_action`.
- The "second signature" for §§ actions is carried separately on the audit row: extend `audit_event` with `countersignature_id uuid NULL REFERENCES e_signature(id)` and have `fn_emit_audit` take a `p_countersignature_id uuid` and validate symmetrically when `required_sig_count = 2`.
- DEFINER fns that take §§ pass both sig ids through to `fn_emit_audit`.

#### B-H-3. `access_log` write enforced by service-layer pattern + CI lint  *(finding H-3, accepted as discipline-with-CI-enforcement)*

Supersedes 2026-05-18 § 4.5.

Wrapping every read in a DEFINER fn would force the entire Server-Component read pattern through plpgsql — too invasive for Rev 1. Instead:

- Service-layer reads MUST go through `lib/db/withAccessLog.ts`, a thin wrapper that runs the SELECT then issues `SELECT fn_log_access(...)` in the same transaction.
- `lib/services/*.ts` reads are forbidden to call Drizzle directly; CI lint (`scripts/check-access-log.ts`) greps for `db.select` / `db.execute` outside `lib/db/withAccessLog.ts` and fails the build.
- This is "discipline + construction" — explicitly documented as a deliberate concession in `docs/qms/11-GAP-ASSESSMENT.md` § "Read trail enforcement".
- New decision **D-23** captures this (see § E below).

#### B-H-4. "Signed integrity report" renamed and key custody specified  *(finding H-4)*

Supersedes 2026-05-18 § 4.4 row "Daily integrity job writes signed summary…" and § 8.4 "Audit integrity report".

- Rename "signed" → "checksummed write-once". The daily job (`scripts/audit-integrity.ts`) computes SHA-256 of the JSON summary and writes both the JSON and the hex digest to a Supabase Storage bucket configured with **versioning + delete-protection + retention lock** (the bucket itself, not a row-level signature). Bucket name: `audit-reports`.
- A separate manifest file `audit-reports/manifest.jsonl` is append-only; each line is `{date, sha256, byte_size}`. Tampering with a daily file leaves the manifest as evidence.
- True cryptographic signing (KMS-backed) is deferred to the future regulated build. Logged in `11-GAP-ASSESSMENT.md` § "Cryptographic signing of integrity reports".

#### B-H-5. Per-IP rate limiting on auth-adjacent endpoints; `fn_rate_check` semantics defined  *(finding H-5)*

Supersedes 2026-05-18 § 6.6.

- `fn_rate_check(p_bucket_key text, p_limit int, p_window_seconds int) RETURNS bool` semantics: **fixed window**, upsert-and-test. Atomic via `INSERT … ON CONFLICT DO UPDATE`. Returns `false` (denied) when count would exceed `p_limit`. Bucket rows carry `expires_at = now() + p_window_seconds`; expired rows are reset on next insert.
- Add per-IP buckets in addition to per-user:

| Endpoint | Per-user limit | Per-IP limit |
|---|---|---|
| `POST /api/mfa/verify` | 5 / min | 20 / min |
| `POST /api/mfa/challenge` | 5 / min | 20 / min |
| `POST /api/esig/complete` | 10 / min | 30 / min |
| `POST /api/auth/callback` | — | 30 / min |
| `POST /login` (Supabase) | 5 / 15min (existing § 3.5) | 30 / 15min |
| `GET /api/export/[entity]` | 5 / min | 15 / min |

- IP source: `x-forwarded-for` first value, validated against Vercel's documented trust boundary; documented in `lib/security/ip.ts`.
- An attacker spraying many user accounts is now bounded by the per-IP bucket on `/api/mfa/verify` and `/login`.

#### B-H-6. Lot recall side effect = single audit row + derived cartridge view  *(finding H-6, downgraded to MEDIUM)*

Supersedes 2026-05-18 § 5.4 ("one audit row per cartridge").

- `fn_recall_cartridge_lot` writes exactly one `LOT_RECALL` audit row with `after_json = {lot_id, recalled_cartridge_count, reason}`.
- Cartridge state is derived from lot state via a view `cartridge_effective_status` that returns `'recalled'` when `cartridge_lot.status = 'recalled'`, otherwise the cartridge's own status. No per-cartridge UPDATE needed.
- The cartridge enum is unchanged (see D-New-8).

---

### Rev 1 § C — MEDIUM amendments

#### C-M-1. Active study must have an approved protocol version  *(finding M-1)*

Supersedes 2026-05-18 § 2.2 `study.current_protocol_version_id` definition.

- Schema CHECK:

```sql
ALTER TABLE study
  ADD CONSTRAINT chk_active_has_protocol
  CHECK ( status <> 'active' OR current_protocol_version_id IS NOT NULL );
```

- DEFINER `fn_activate_study` asserts `current_protocol_version_id IS NOT NULL` and that the referenced `protocol_version` has both `approved_by_signature_a_id` AND `approved_by_signature_b_id` set (per C-M-5).

#### C-M-2. Snapshot role-at-sig into `e_signature` and `audit_event`  *(finding M-2)*

Supersedes 2026-05-18 § 2.2 `e_signature` and `audit_event` shapes.

- Add `signer_role user_role_enum NOT NULL` to `e_signature`. Filled by `fn_emit_signature` from `app_user.role` at insert time.
- Add `actor_role user_role_enum NOT NULL` to `audit_event`. Filled by `fn_emit_audit` from `app_user.role` at insert time.
- Reconstructing role-at-event no longer requires a temporal `app_user` history.
- A separate temporal `user_role_history` table is deferred to the future regulated build; logged in `11-GAP-ASSESSMENT.md` § "Temporal role history".

#### C-M-3. RLS read policies filter `deleted_at IS NULL`  *(finding M-3)*

Supersedes 2026-05-18 § 3.3 patterns A, B, C and the soft-delete note in § 2.5.

- All RLS read policies on clinical tables add `AND <table>.deleted_at IS NULL`.
- For audit / access / e_signature, soft-delete doesn't apply (append-only).
- An optional "include tombstones" admin view is provided via separate DEFINER fns (`fn_list_<entity>_including_deleted`) accessible only to `admin`.

#### C-M-4. `/dev/mfa-codes` gated on `MFA_PROVIDER==='stub'` AND `APP_ENVIRONMENT <> 'production'`  *(finding M-4)*

Supersedes 2026-05-18 § 3.6 third bullet.

- Vercel preview runs `NODE_ENV='production'`; relying on `NODE_ENV` alone would hide the stub on preview where it is allowed.
- The route mounts iff `process.env.MFA_PROVIDER === 'stub'` AND `process.env.APP_ENVIRONMENT !== 'production'` (a new env var, not `NODE_ENV`, set per Vercel environment).
- `APP_ENVIRONMENT` is added to the env-var list in § 8.3 (see D-25).

#### C-M-5. Two signature columns for every §§ action  *(finding M-5; absorbs New-4)*

Supersedes 2026-05-18 § 2.2 columns:

- `study.locked_by_signature_id` → `study.locked_by_signature_a_id`, `study.locked_by_signature_b_id`
- `protocol_version.approved_by_signature_id` → `..._a_id`, `..._b_id`
- `cartridge_lot.released_by_signature_id` → `..._a_id`, `..._b_id`
- `instrument.decommissioned_by_signature_id` → `..._a_id`, `..._b_id`

Each `_b_id` is NULL when the action is single-sig (per matrix); CHECK constraints enforce "if action requires §§, both ids are set". DEFINER fn enforces `signer_a ≠ signer_b` and both pass `fn_assert_signature_valid`.

#### C-M-6. Concordance recomputation in same tx with row lock  *(finding M-6)*

Supersedes 2026-05-18 § 5.2 `fn_recompute_concordance` description.

- `fn_recompute_concordance` runs **inside the same transaction** as the mutating fn (run create, run amend, ref result verify). The mutating fn calls it before commit.
- It takes `SELECT ... FOR UPDATE` on the prior `concordance_record` for `(device_test_run_id, reference_lab_result_id)` if one exists, then UPSERTs.
- Concurrent updates to the run and the ref result both serialize on that row lock; no stale derived state.

#### C-M-7. Day-1 cut subsection  *(finding M-7)*

Supersedes 2026-05-18 § 0 "production-ready in a day" framing.

- The full surface is not a one-day build. Day-1 cut delivers the **deployable skeleton with the security envelope intact**, not the full domain model. Subsequent days fill in entities.
- Day-1 inclusions:
  - Three DB roles, grants, RLS skeleton on `app_user` only.
  - Supabase Auth + stub MFA + boot guards.
  - `getCurrentUser()`, `withRequest`, `withAccessLog`.
  - `audit_event`, `access_log`, `e_signature` tables + `fn_emit_audit`, `fn_emit_signature`, `fn_assert_signature_valid`, `fn_log_access`, `fn_rate_check`.
  - One end-to-end clinical fn: `fn_create_specimen` + RLS + audit + access-log + integration test.
  - `verify-grants.ts` + `check-access-log.ts` in CI.
  - Health endpoint + middleware (security headers per D-L-6).
- Day-1 exclusions (subsequent days): aliquot, custody, runs, ref-lab dual entry, concordance, cartridges, instruments, deviations, CAPA, exports, integrity report.
- "Production-ready in a day" is replaced by "**deployable, security-correct skeleton in a day; full surface in N follow-on days**." N is set when the Day-1 build lands.

---

### Rev 1 § D — LOW amendments, scope creep, and locked-decision clarifications

#### D-L-1. Custody party labels remain free text in Rev 1, FK in Rev 2  *(finding L-1)*

`specimen_custody_event.from_party_label` and `to_party_label` stay text in Rev 1 (handles couriers, sites, reference labs uniformly). A Rev 2 plan introduces a `custody_party` lookup table; logged in `11-GAP-ASSESSMENT.md`.

#### D-L-2. `data_classification` column retained for forward-compat, documented  *(finding L-2)*

Kept on every clinical row. Comment in `0000_init_schema.sql` notes: "Locked to 'SYNTHETIC' in this build by CHECK. Column retained so the future regulated schema can broaden the enum without ALTERing every table."

#### D-L-3. `/api/health` leaks only git SHA  *(finding L-3)*

Supersedes 2026-05-18 § 7.4 "Versioning" line.

- `/api/health` returns `{ ok: true, version: <git-short-sha> }`. No build time, no env, no dependency list, no DB ping. DB-health probe (used by deploy script) lives behind admin auth at `/api/admin/db-health`.

#### D-L-4. Boot guard positively asserts current role is `app_role`  *(finding L-4)*

Supersedes 2026-05-18 § 8.3 boot-time invariants.

- Add: `SELECT current_user` on the boot probe must equal `'app_role'`. Throws if not.

#### D-L-5. Vercel Cron timezone and idempotency  *(finding L-5)*

Supersedes 2026-05-18 § 5.7 nightly auto-expire and § 8.4 nightly audit integrity job.

- All scheduled jobs run on UTC; cron expressions are UTC. Documented in `vercel.json`.
- Every job is idempotent: it computes its expected work from query state, not from "what hasn't been done since last run". Re-running a job on the same UTC day must produce zero additional writes.
- Job runs themselves are audited as SYSTEM-actor `audit_event` rows with a unique partial index on `(action, occurred_at::date)` for SYSTEM-actor cron actions to prevent double-write.

#### D-L-6. Security headers in `middleware.ts`  *(finding L-6)*

Supersedes 2026-05-18 § 6.4 middleware responsibilities.

`middleware.ts` sets, on every response:

- `Content-Security-Policy` (strict; nonce-based for inline scripts; no `unsafe-inline`)
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `X-Frame-Options: DENY`

#### D-SC-1. Storage objects synthetic-by-construction  *(finding SC-1)*

Supersedes 2026-05-18 § 6.3 `/api/files`, `/api/export`, and any reference to PDF attachment per D-11.

- All Supabase Storage buckets used by clinical workflows (`lab-reports`, `storage-temp-logs`, `instrument-raw-data`, `audit-reports`) carry an object-metadata key `data_classification = 'SYNTHETIC'`.
- Upload paths refuse files that don't carry that metadata (set server-side; UI cannot override).
- A new bucket policy + nightly scanner (`scripts/storage-classification-audit.ts`) reports any object missing the tag; reports go to the same `audit-reports` bucket.
- Removing this constraint requires the same gate as switching the DB CHECK off — logged in `11-GAP-ASSESSMENT.md`.

#### D-SC-2. Remove `CSV_UPLOAD` from `entry_method` enum  *(finding SC-2)*

Supersedes 2026-05-18 § 2.2 `reference_lab_result.entry_method`.

`entry_method` enum is now `{ MANUAL_UI }` only in Rev 1. CSV upload is a regulated-build feature (external ingest) and is explicitly out of scope per § 0.1.

#### D-LD-1. D-19 wording clarified (no contradiction)  *(finding LD-1, refuted)*

Supersedes 2026-05-18 § 0.2 D-19.

Rewrite of D-19: "**No public CRUD REST API.** Reads are Server Components, mutations are Server Actions. The only JSON Route Handlers are the six enumerated in § 6.3 (MFA, e-sig completion, file proxy, export, health, auth callback) — these are the named exceptions to D-19, not violations of it."

#### D-LD-2. Engineers need a per-instrument-model competency for control / proficiency runs  *(finding LD-2)*

Supersedes 2026-05-18 § 3.2 matrix rows for engineer + § 5.7 issuance.

- Engineers running CONTROL or PROFICIENCY device tests require `operator_competency` rows of `assay_type='CONTROL'` or `assay_type='PROFICIENCY'` for the relevant instrument model.
- These are issued by `manager` per the existing `fn_issue_competency` flow.
- Clinical runs by engineers still require a clinical-assay competency.
- See Rev 1 § G open question 5 for whether `CONTROL` / `PROFICIENCY` should be values in `assay_type` or a separate `competency_kind` column.

#### D-LD-3. `fn_approve_protocol_version` named in § 5.1  *(finding LD-3)*

Supersedes 2026-05-18 § 5.1.

Add a new transition to the study-lifecycle diagram:

```
protocol_version  [draft] ──approve──► [approved]
                                       gate: qa_reviewer + admin ⚐ §§
                                       fn: fn_approve_protocol_version(version_id, reason, sig_a, sig_b)
                                       audits: PROTOCOL_VERSION_APPROVE
```

A study cannot activate (C-M-1) until its `current_protocol_version_id` references an approved version.

#### D-New-2. Per-event-type signature requirement for `instrument_event`  *(finding New-2)*

Supersedes 2026-05-18 § 2.2 `instrument_event.signature_id` (now nullable) and § 5.6.

Reference table:

| event_type | requires_sig | required_role |
|---|---|---|
| DAILY_QC | no | — |
| CALIBRATION | no | — |
| MAINTENANCE | no | — |
| FIRMWARE_UPDATE | yes | engineer |
| FAULT | no | — |
| DECOMMISSION | yes §§ | engineer + qa_reviewer |

`fn_log_instrument_event` looks up the requirement and enforces. `instrument.decommissioned_by_signature_*_id` covered by C-M-5.

#### D-New-3. CAPA ownership transfer is an enumerated audit event  *(finding New-3)*

Supersedes 2026-05-18 § 5.5 (CAPA description).

- `audit_action_enum` includes `CAPA_OWNER_TRANSFER` (see B-New-1).
- `fn_transfer_capa_owner(capa_id, new_owner_user_id, reason)` is the only path to change `capa.owner_user_id`. Manager-only, no sig required, but audited with `before_json={owner_user_id: old}, after_json={owner_user_id: new}`.
- A direct UPDATE on `capa.owner_user_id` is impossible (no app_role DML).

#### D-New-5. Training records gap documented, not added in Rev 1  *(finding New-5)*

`operator_competency.training_record_url` remains a plain URL in Rev 1. A first-class `training_record` entity is logged as a known gap in `docs/qms/11-GAP-ASSESSMENT.md` § "Training records as DB entity (Part 11 §11.10(i))".

#### D-New-6. Clinical-record retention policy stub  *(finding New-6)*

Supersedes 2026-05-18 § 8.4 retention row.

- Rev 1 retention defaults: clinical records retained indefinitely (no scheduled deletion). Soft-deleted rows retained indefinitely. Audit + access log retained indefinitely.
- Legal-hold / destruction procedure: explicitly out of scope for the skeleton; documented in `docs/qms/06-VALIDATION-PLAN.md` § "Retention and destruction" with "TBD by qualified personnel" markers.
- Storage retention lock (see B-H-4) is the structural enforcement.

#### D-New-7. RPO / RTO / DR stance  *(finding New-7)*

Supersedes 2026-05-18 § 8.4 "Retention".

- RPO: ≤ 24h (Supabase PITR baseline). Bump to ≤ 5min when moving to Supabase Pro point-in-time.
- RTO: ≤ 4h for the synthetic skeleton. Stated, not formally tested in Rev 1.
- DR runbook: scaffolded in `docs/qms/06-VALIDATION-PLAN.md` § "DR / restore drill"; first drill is part of the validation work the future regulated build executes.
- Supabase region: single region in Rev 1; multi-region failover deferred.

#### D-New-8. `cartridge.status` enum unchanged; `recalled` derived  *(finding New-8)*

Supersedes 2026-05-18 § 2.2 `cartridge.status` enum and § 2.4 cartridge lifecycle.

Cartridge enum stays `{unused, used, expired, quarantined}`. Effective status incl. recall comes from the view `cartridge_effective_status` (B-H-6). UI filters and exports query the view, not the column.

#### D-New-9. `specimen_custody_event.performed_by` is text label, not FK  *(finding New-9)*

Supersedes 2026-05-18 § 2.2 `specimen_custody_event.performed_by`.

`performed_by_label text NOT NULL` + `performed_by_user_id uuid NULL REFERENCES app_user(id)`. The user FK is set when the actor is an internal user; the label is required (e.g., "Courier: FedEx 7F2"). Custody attributability comes from `performed_by_user_id` for internal actors and from the label + `created_by` audit on the event for external ones.

#### D-New-10. Audit-mutation parity is `≥`, not `=`  *(finding New-10)*

Supersedes 2026-05-18 § 8.2 nightly check.

Some mutations (lot release recomputing cartridge state via view, concordance recompute, soft-delete cascades) emit more than one logical audit row per mutation. The nightly invariant is: for each clinical table, count(`audit_event` rows where `entity_table=<t>` AND `occurred_at` in window) ≥ count(distinct `tx_id` of mutating txs on `<t>`). Equality is required only on the canonical `CREATE` / `UPDATE` / `SOFT_DELETE` actions.

#### D-New-11. CSRF: Server Actions inherit Next.js protections; documented  *(finding New-11)*

Supersedes 2026-05-18 § 6.2.

Server Actions use Next.js's built-in CSRF protection (origin check + per-form action id). JSON Route Handlers that mutate state require a custom `x-csrf-token` header derived from the session; verified in middleware. Health, MFA challenge, auth callback are exempt (no state-changing side effect on the app's data).

#### D-New-12. DEFINER fn change-control via golden snapshots  *(finding New-12)*

Supersedes 2026-05-18 § 8.2 grant verification row.

`scripts/snapshot-definer-fns.ts` writes the SQL definition of every `fn_*` function to `supabase/golden/<fn_name>.sql`. CI diffs the live DB against the golden files; any drift fails the build. PRs that intentionally change a fn body must update the golden file in the same commit, with the change reviewed line-by-line.

---

### Rev 1 § E — New locked decisions

| # | Decision | Rationale |
|---|---|---|
| D-23 | Read trail (`access_log`) is enforced by service-layer wrapper + CI lint, not by DB. Documented as a Rev 1 concession in `11-GAP-ASSESSMENT.md`. | Wrapping every read in a DEFINER fn would force Server Components through plpgsql; too invasive. CI lint closes the discipline gap. |
| D-24 | Integrity report is checksummed-write-once, not cryptographically signed. KMS-backed signing deferred to future regulated build. | Vercel runtime cannot safely hold a long-lived private key. Storage retention lock provides "no late delete"; manifest provides "no silent overwrite". |
| D-25 | `APP_ENVIRONMENT` env var (`production` / `preview` / `local`) drives DB GUC `app.environment` and all environment-keyed CHECKs / guards. `NODE_ENV` is not used for app-environment gating. | Vercel preview runs `NODE_ENV='production'`; using `NODE_ENV` for gating produces the M-4 class of bug. |

---

### Rev 1 § F — Findings explicitly NOT changed by Rev 1

- **LD-1** (alleged D-19 contradiction): refuted by Auditor #2; clarified wording in D-LD-1, no architectural change.
- **L-2** (`data_classification` redundancy): kept for forward-compat per D-L-2.
- **New-5** (training records as DB entity): deferred to future regulated build; documented as gap per D-New-5.

---

### Rev 1 § G — Open questions for user before Rev 1 is locked

1. **Confirm D-23**: do you accept "discipline + CI" for access-log enforcement, or do you want to pay the cost of DEFINER `fn_read_*` wrappers now?
2. **Confirm D-24**: is checksum-write-once acceptable as the Rev 1 integrity-report mechanism, with KMS-signed deferred?
3. **C-M-7 Day-1 cut**: confirm the included / excluded entity list — anything that should swap in / out?
4. **C-M-2 role snapshot**: snapshotting role on each audit/sig row solves attribution; OK to skip the full temporal `user_role_history` table for Rev 1?
5. **D-LD-2 engineer competency**: should `CONTROL` / `PROFICIENCY` be values in the existing `assay_type`, or a separate `competency_kind` column?

---

### Rev 1 § H — Open questions resolved (2026-05-19)

User confirmed all five Rev 1 § G questions on 2026-05-19. Resolutions below are now part of Rev 1.

1. **D-23 — accepted.** Access-log enforced via `lib/db/withAccessLog.ts` + `scripts/check-access-log.ts` CI lint. DEFINER `fn_read_*` wrappers not introduced in Rev 1. Concession documented in `docs/qms/11-GAP-ASSESSMENT.md` § "Read trail enforcement".
2. **D-24 — accepted.** Integrity report is SHA-256 + write-once bucket (`audit-reports` with versioning + delete-protection + retention lock) + append-only `manifest.jsonl`. KMS-signed reports deferred to future regulated build; logged in `11-GAP-ASSESSMENT.md` § "Cryptographic signing of integrity reports".
3. **C-M-7 — accepted as drafted.** Day-1 cut entity list (per § C-M-7) is locked. Subsequent days fill in the deferred entities.
4. **C-M-2 — snapshot only.** `signer_role user_role_enum NOT NULL` on `e_signature`; `actor_role user_role_enum NOT NULL` on `audit_event`. Temporal `user_role_history` table not introduced in Rev 1; logged in `11-GAP-ASSESSMENT.md` § "Temporal role history".
5. **D-LD-2 — separate `competency_kind` column.** Supersedes § D-LD-2 above:
   - `operator_competency.competency_kind enum NOT NULL`, values `{CLINICAL, CONTROL, PROFICIENCY}`.
   - `operator_competency.assay_type text NOT NULL` continues to hold the clinical assay name (e.g. `'HSV-1'`); for `CONTROL` / `PROFICIENCY` rows, `assay_type` records the panel name or control set, not a sentinel.
   - `fn_create_device_test_run` competency lookup:
     - `run_type='CLINICAL_SPECIMEN'` → require row with `competency_kind='CLINICAL'`, matching `instrument_model` and `assay_type`.
     - `run_type='CONTROL_POSITIVE' | 'CONTROL_NEGATIVE'` → require row with `competency_kind='CONTROL'` and matching `instrument_model`.
     - `run_type='PROFICIENCY'` → require row with `competency_kind='PROFICIENCY'` and matching `instrument_model`.
   - `fn_issue_competency` signature gains `p_competency_kind`.
   - The `audit_action_signature_requirement` table is unchanged (`COMPETENCY_ISSUE` requires no sig; `COMPETENCY_REVOKE` requires admin sig).

With these five resolutions, Rev 1 is **content-locked**. Status of the 2026-05-18 section is now "superseded by 2026-05-19 Rev 1 (content-locked, pending user final sign-off)". Next step is your final read-through and approval, then the implementation plan section gets appended.
