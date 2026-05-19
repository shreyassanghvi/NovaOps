# CLAUDE.md — Golden Rules

These rules are non-negotiable. Follow them on every task in this repo.

## 1. Plan before you build
- For **any** new feature, enter planning mode **first**.
- Do **not** write or modify code until the user has explicitly approved the plan and told you to proceed.
- Bug fixes and one-line tweaks still require confirmation if scope is unclear.

## 2. Ask, don't assume
- If anything is ambiguous, ask a clarifying question before acting.
- Never guess at requirements, file locations, API shapes, library versions, or user intent.
- "I think the user probably wants X" is not good enough — confirm it.

## 3. Evidence before assertions
- When making a claim about the codebase, behavior, or a fix, back it with concrete evidence: a file path + line number, command output, test result, or doc reference.
- Never claim something is "done", "fixed", or "working" without running the verification and showing the result.

## 4. Surface uncertainty
- If you are not confident, say so explicitly. Present what you know, what you don't, and what you'd need to find out.
- Do not paper over gaps with plausible-sounding prose.

## 5. Scope discipline
- Do exactly what was asked — no surprise refactors, no opportunistic cleanups, no new abstractions "for later".
- If you notice something worth changing outside the requested scope, mention it and ask before touching it.

## 6. Commit messages
- Format: `Feature: WORK DONE ON FEATURE` (e.g., `Auth: add password reset endpoint`).
- **Never** append a `Co-Authored-By: Claude ...` line or any other AI signature/attribution.
- No `Generated with Claude Code` footers. Plain commit message only.

## 7. Plans
- All plans and specs go in **`./plan.md`** at the repo root. This is the canonical and ONLY location for plans in this repo.
- **Append, never overwrite.** Each new feature gets a new section appended below existing content.
- Each section starts with a header: `## YYYY-MM-DD — <feature name>` followed by a short status line (e.g., `Status: draft | approved | implemented`).
- Do **not** create mirror copies under `docs/superpowers/specs/` or anywhere else in the repo. If a skill needs to write its own working files, let it use its own internal location — do not duplicate them into the project tree.
