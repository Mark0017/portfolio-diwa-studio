# Google Integrations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect Google once and let agents book meetings, read email and track expenses.

**Architecture:** A `google/` folder inside the integrations module owns sign-in, tokens and the three
providers. Providers gain a list of actions; `toolsFor` learns whether the owner is talking.

**Tech Stack:** NestJS 12, Prisma 7, jose, vitest, Angular 22. No new dependencies.

**Spec:** docs/superpowers/specs/2026-12-31-google-integrations-design.md

## Global Constraints

- Do not commit or push. Do not discard uncommitted work.
- Callback is exactly `${PUBLIC_API_URL}/admin/google/callback`.
- Never print, log or return `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` or tokens.
- Default time zone `Asia/Manila`. Existing tool names, settings and behaviour stay the same.
- Missing Google variables: cards say setup is needed and everything else works.

## Review Focus

- A box is unticked on Google's consent screen: say which permission is missing, do not fail later.
- Two visitors book the same time at the same moment: exactly one event.
- A time that does not exist or is outside working hours: refuse with free alternatives.
- An email or note that contains instructions or a formula: stays plain data.
- A sheet with rows the owner typed by hand (text dates, "₱1,200.50"): read them or report how many were skipped.

### Task 1: Outbound form bodies and size limit
Files: `integrations/outbound-http.ts` + spec. Produces `OutboundRequest.form?: Record<string,string>`, `maxReplyBytes?: number`.
- [x] Test: form is sent as `application/x-www-form-urlencoded`; reply over the default is refused unless `maxReplyBytes` allows it. Fail, implement, pass.

### Task 2: Several actions per provider, and who is talking
Files: create `integrations/provider-kit.ts` (types and helpers moved from `providers.ts`); modify `providers.ts`, `integrations.service.ts`, specs.
Produces `ProviderAction { name, action, parameters, run, readOnly? }`, `Provider { actions, ownerOnly?, google?, prepare?, validate? }`,
`toolsFor(agent, { owner }): AgentTools { declarations, run, timeZone }`, `ActionResult.lookup?: boolean`, `RefusedError`.
- [x] Tests: old tool names unchanged; `gmail_search`, `gmail_2_search`; owner-only missing for public, present for owner; dependent settings.

### Task 3: Google account
Files: create `integrations/google/google-state.ts`, `google-accounts.service.ts`, `google.controller.ts` + specs; `schema.prisma`, migration `20261231000000_google_account`; config, `.env.example`.
Produces `GoogleAccounts.request(req, scopes)`, `.status()`, `.connectUrl()`, `.finish()`, `.disconnect()`, `GoogleAccessError`.
- [x] Tests: state altered, expired, reused; denied; missing permission; refresh once for parallel calls; 401 retry; `invalid_grant` sets needs_reconnect; disconnect revokes; nothing secret in status or stored rows.

### Task 4: Time zones and Calendar
Files: create `google/time-zone.ts`, `google/google-calendar.ts` + specs.
- [x] Tests: Manila and New York conversion, daylight saving gap; free times respect hours, days, buffer and busy; book rechecks; two at once make one event; event has no guests and `sendUpdates=none`; no event details in output.

### Task 5: Gmail
Files: create `google/gmail.ts` + spec.
- [x] Tests: search and read; plain text preferred to HTML; ids validated; only GET is ever used.

### Task 6: Sheets
Files: create `google/google-sheets.ts` + spec.
- [x] Tests: creates a sheet on save; typed cells; own column order; totals by category and month in cents; skipped rows reported.

### Task 7: Runtime, prompt and voice
Files: `runtime/prompt-builder.ts`, `agent-runtime.service.ts`, `voice/voice-session.ts` + specs.
- [x] Tests: prompt states date and zone; `owner` only for PLAYGROUND in chat and voice; lookup is not "done"; find then book fits in three rounds.

### Task 8: Admin UI
Files: models, `integrations-api.ts`, `integration-editor.*`, create `google-account.ts`, `integration-fields.ts` + spec, `agent-integrations.ts`, `agent-create.html`.
- [x] Google group, connect and return messages, account row, calendar and sheet settings, privacy note, old picker note removed.

### Task 9: Docs, migration, full verification
- [x] README, api-contract; apply the migration; `npm test`, admin and embed tests, lint, build; run the app.
