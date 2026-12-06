# Portfolio Floating Launchers Implementation Plan

> **Superseded (2026-12-06):** replaced by a single combined widget. The chat widget (`apps/frontend/embed`) now also does voice when the agent has it, and the portfolio shows only that one launcher (`DiwaLoader.showLauncher` / `open`). Kept for history.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On page load, the portfolio shows the featured agent's chat launcher (bottom-right) and voice orb launcher (bottom-left), closed, without overlapping. The card buttons reuse the same launchers.

**Architecture:** All logic lives in the existing `DiwaLoader` service: fixed corners per kind, a per-kind operation queue so page-load start and card clicks never race, and a new non-throwing `showLaunchers(agent)`. The root `App` calls it once the page has rendered and the browser is idle. The `embed` and `embed-orb` apps and the API are unchanged.

**Tech Stack:** Angular 22 (signals, standalone), Vitest 5 (new for this app, configured like `apps/backend/api`), Playwright (manual browser check, not committed).

**Spec:** `docs/superpowers/specs/2026-12-06-portfolio-floating-launchers-design.md`

## Global Constraints

- Corners: chat `'bottom-right'`, voice `'bottom-left'`, always passed as `position` to `init()` on the portfolio.
- Page-load start uses `autoOpen: false`. Card buttons use `autoOpen: true`.
- `deployment: 'portfolio'` and `apiUrl: environment.apiUrl` on every `init()`.
- Page-load start never throws and shows nothing to the visitor on failure. Card buttons keep their current error messages.
- Loader scripts are fetched only after `afterNextRender` + `whenIdle`.
- Nx can't run on this machine: run Vitest and Angular directly (commands below). No commits unless the user asks.

## Review Focus

1. A visitor clicks Chat or Talk before the page-load start finishes. Expected: no double `init()`, and the clicked agent ends up open. Covered by the Task 1 test `serializes page-load start and a card click`.
2. Phone width (390px). Expected: both launchers are visible in their corners, and an open panel isn't covered by the other launcher in a way that blocks closing it. Covered by Task 2, Step 4 (browser check at 390×844).
3. The API is down or returns no agents. Expected: no launchers, no uncaught errors, and the AI Solutions section shows its own error. Covered by the Task 1 test `resolves quietly when a loader fails`, plus Task 2, Step 3 (empty-list guard).
4. The featured agent has no voice. Expected: chat launcher only, and the orb script is never fetched. Covered by the Task 1 test `skips the voice orb when the agent has no voice`.
5. The visitor already opened another agent from a card, then the idle start fires. Expected: the visitor's choice isn't replaced. Covered by the Task 1 test `does not replace an agent the visitor already opened`.

---

### Task 1: DiwaLoader: corners, queue, `showLaunchers`

**Files:**
- Create: `apps/frontend/portfolio-site/vitest.config.mts` (copy of `apps/backend/api/vitest.config.mts` with `name: 'portfolio-site'`, `cacheDir: '../../../node_modules/.vite/apps/frontend/portfolio-site'`, `coverage.reportsDirectory: '../../../coverage/apps/frontend/portfolio-site'`, include `src/**/*.spec.ts`)
- Modify: `apps/frontend/portfolio-site/src/app/services/diwa-loader.ts`
- Test: `apps/frontend/portfolio-site/src/app/services/diwa-loader.spec.ts`
- Modify: `apps/frontend/portfolio-site/tsconfig.app.json` (exclude `src/**/*.spec.ts` if not already excluded)

**Interfaces:**
- Produces:
  - `export const LAUNCHER_CORNERS: Record<LoaderKind, 'bottom-right' | 'bottom-left'> = { chat: 'bottom-right', voice: 'bottom-left' }`
  - `DiwaLoader.showLaunchers(agent: Pick<PortfolioAgent, 'id' | 'voiceEnabled'>): Promise<void>`. It never rejects. It starts chat, then voice if `voiceEnabled`, each with `autoOpen: false`, and skips any kind that already has an active agent.
  - `openChat(agentId)` / `openVoice(agentId)` keep their signatures and error messages, and now pass `position: LAUNCHER_CORNERS[kind]`.
  - All operations on one kind run one at a time, in call order. Implement with a per-kind promise chain.

**Test harness:** build the service without TestBed via `runInInjectionContext(Injector.create({ providers: [{ provide: DOCUMENT, useValue: fakeDoc }] }), () => new DiwaLoader())`. `fakeDoc` has `createElement()` returning a plain object, `head.appendChild(el)` that records `el.src` and calls `el.onload()` (or `el.onerror()` for URLs marked failing) in a microtask, and `defaultView: { Diwa: fakeChat, DiwaOrb: fakeOrb }`. Each fake API has `init`, `open`, `close` and `destroy` as `vi.fn()`, where `init` resolves after a microtask and tracks the maximum number of concurrent calls.

- [ ] **Step 1: Write the failing tests in `diwa-loader.spec.ts`**
  - `starts the chat launcher closed in the bottom-right`: after `showLaunchers({ id: 'a1', voiceEnabled: false })`, `fakeChat.init` was called with `{ agentId: 'a1', apiUrl: environment.apiUrl, deployment: 'portfolio', position: 'bottom-right', autoOpen: false }`.
  - `starts the voice orb closed in the bottom-left when the agent has voice`: `voiceEnabled: true` leads to `fakeOrb.init` being called with `position: 'bottom-left', autoOpen: false`.
  - `skips the voice orb when the agent has no voice`: `fakeOrb.init` was not called, and the appended script srcs equal `[environment.embedLoaderUrl]`.
  - `resolves quietly when a loader fails`: with the embed loader URL marked failing, `await expect(loader.showLaunchers(...)).resolves.toBeUndefined()`. A later `openChat('a1')`, with the URL no longer failing, calls `fakeChat.init` (the retry works).
  - `opens the launcher's own agent without re-initialising`: after `showLaunchers({ id: 'a1', ... })`, `await loader.openChat('a1')` gives `fakeChat.open` called once and `fakeChat.init` called once.
  - `switches the orb to another agent and keeps the bottom-left corner`: after `showLaunchers({ id: 'a1', voiceEnabled: true })`, `await loader.openVoice('a2')` gives `fakeOrb.destroy` called, and the last `fakeOrb.init` call is `{ agentId: 'a2', ..., position: 'bottom-left', autoOpen: true }`.
  - `serializes page-load start and a card click`: start `showLaunchers({ id: 'a1', voiceEnabled: false })` and `openChat('a2')` without awaiting, then await both. The max concurrent `fakeChat.init` is `1`, and the last `fakeChat.init` call has `agentId: 'a2', autoOpen: true`.
  - `does not replace an agent the visitor already opened`: `await openChat('a2')`, then `await showLaunchers({ id: 'a1', voiceEnabled: true })`. `fakeChat.init` was called exactly once (with `a2`), and `fakeOrb.init` was called with `agentId: 'a1'`.

- [ ] **Step 2: Run the tests and confirm they fail**
  Run: `npx vitest run --config apps/frontend/portfolio-site/vitest.config.mts`
  Expected: FAIL (`showLaunchers` / `LAUNCHER_CORNERS` don't exist yet).

- [ ] **Step 3: Implement in `diwa-loader.ts`**
  Refactor `open(kind, agentId)` into a queued `start(kind, agentId, autoOpen): Promise<void>` that keeps today's script-load and error-message behaviour, passes `position: LAUNCHER_CORNERS[kind]`, and calls `api.open()` when the agent is already active and `autoOpen` is true. `showLaunchers` enqueues chat (and voice) with `autoOpen: false`, skips a kind whose `active[kind]` is set when its turn runs, and catches every error.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npx vitest run --config apps/frontend/portfolio-site/vitest.config.mts`
  Expected: 8 passed.

### Task 2: Start the launchers from `App`

**Files:**
- Modify: `apps/frontend/portfolio-site/src/app/app.ts`

**Interfaces:**
- Consumes: `DiwaLoader.showLaunchers(agent)` (Task 1), `PortfolioApi.loadAgents()`, `PortfolioApi.featuredAgent` (existing), `whenIdle()` from `shared/idle.ts`.

- [ ] **Step 1: In the `App` constructor**, register `afterNextRender(() => destroyRef.onDestroy(whenIdle(() => void this.startLaunchers())))`, the same pattern as `AiSolutionsSection`.
- [ ] **Step 2: Add `private async startLaunchers(): Promise<void>`**: `await api.loadAgents()`, read `api.featuredAgent()`, and return if it's null. Otherwise `await loader.showLaunchers(agent)`.
- [ ] **Step 3: Type-check and test**
  Run: `npx tsc -p apps/frontend/portfolio-site/tsconfig.app.json --noEmit` (expected: no output) and the Vitest command from Task 1 (expected: 8 passed).
- [ ] **Step 4: Browser check** (scratchpad Playwright script against the running dev servers: portfolio :4200, embed :4400, orb :4500, API :3000)
  - At 1366×850, without clicking anything: `#diwa-chat-widget` sits at the bottom-right and `#diwa-orb-frame` at the bottom-left, and their rectangles don't intersect.
  - Clicking the card's Chat opens the chat panel on the right, and clicking Talk opens the voice panel on the left. Take screenshots.
  - At 390×844, both launchers are visible in their corners. Take a screenshot.
  - No uncaught page errors in the console.
