# Portfolio: always-visible chat and voice launchers

> **Superseded (2026-12-06):** replaced by a single combined widget. The chat widget (`apps/frontend/embed`) now also does voice when the agent has it, and the portfolio shows only that one launcher (`DiwaLoader.showLauncher` / `open`). Kept for history.

Short design (small change). Date: 2026-12-06.

## Intent

When someone opens the portfolio, they should see the assistant right away: a floating launcher in the bottom corner, the way the earlier `markdave-ai-agent-portfolio` site showed its "Talk to …" orb. Today nothing shows until a visitor clicks **Chat** or **Talk** on an agent card in AI Solutions. When both are opened, the voice orb's launcher covers the chat launcher, because both sit in the same corner.

## Goals

- After the page has rendered and the browser is idle, show the chat widget launcher (closed) for the featured agent. That is `PortfolioApi.featuredAgent`: the featured agent, otherwise the first listed.
- If that agent has voice enabled, also show the voice orb launcher (closed).
- Chat goes in the **bottom-right** corner and voice in the **bottom-left**, so they never overlap.
- The Chat and Talk buttons on the cards keep working. For the agent already loaded, they open its launcher. For another agent, they switch that launcher to it and keep its corner.

## Non-goals

- Changes to the `embed` or `embed-orb` apps, or to the API.
- The old project's combined panel (mic inside the chat box), suggested-question chips, or the "Hi, I'm …" layout. Those are approach B, a separate project.

## Anti-goals

- Slowing the first paint. The loader scripts are fetched only after the browser is idle.
- Showing visitors an error when the launchers fail to load on page load. Fail silently. The card buttons keep their current error messages.

## Constraints (from the code)

- Each loader allows one instance per page. Switching agents requires `destroy()` then `init()`, as `DiwaLoader` already does.
- Both loaders accept `position` and `autoOpen` in `init()`. On the portfolio, the `position` override takes precedence over the agent's own corner setting.
- `POST /public/agents/:id/session` only signs a token and writes nothing to the database. It is throttled at 20 per minute per IP. A page load makes at most 2 calls.

## Approaches

- **A. Start the existing launchers on page load, chat and voice in opposite corners.** *Picked.* A small change, confined to the portfolio site. Gap: chat and voice stay separate panels, and there are no suggested-question chips.
- **B. A, plus rebuild the widget to match the old project fully** (combined chat and voice panel, chips). It touches the embed, voice, admin and API. Deferred.
- **C. Show the chat launcher only.** Simplest, but voice stays hidden until a card click.

## Decided

- Approach A (user's choice).
- Corners: chat on the right, voice on the left (Claude's call; the user mentioned the bottom-left as where they expected a launcher).
- The look comes from the agent's existing Appearance settings, not code: dark theme, avatar, launcher label (e.g. "Talk to angela"), welcome message.

## Left to the builder

- Where the page-load start lives: a call from the root `App` or a small service. It reuses `DiwaLoader` so the card buttons and the floating launchers share one state.
- Tests for `DiwaLoader`: page-load start with closed launchers and fixed corners, voice skipped when the agent has no voice, switching agents from a card keeps the corner, silent failure on page load.

## Known overlap

- The hero section already has an inline chat with the same featured agent. The floating chat widget is a second way into that agent, with its own conversation. Accepted for now.
