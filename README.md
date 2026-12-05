# DIWA AI Agents — portfolio & multi-agent platform

One Nx monorepo containing:

| App | Path | Dev URL | What it is |
| --- | --- | --- | --- |
| `api` | `apps/backend/api` | http://localhost:3000/api | NestJS backend: auth, agents, knowledge, Gemini text + voice, analytics |
| `portfolio-site` | `apps/frontend/portfolio-site` | http://localhost:4200 | Public personal portfolio with a native AI assistant and an "AI Solutions" showcase |
| `saas-admin` | `apps/frontend/saas-admin` | http://localhost:4300 | Private owner control panel: create, configure, test and deploy agents |
| `embed` | `apps/frontend/embed` | http://localhost:4400 | Embeddable chat widget + `embed-loader.js` |
| `embed-orb` | `apps/frontend/embed-orb` | http://localhost:4500 | Embeddable voice orb + `orb-loader.js` |

```
 Browser apps (Angular)                         Server (NestJS, one process)              External
 ─────────────────────                          ────────────────────────────              ────────
 saas-admin ── Supabase login ─ Bearer JWT ──▶  /api/admin/*   OwnerGuard (sub = OWNER)   Supabase Auth (JWKS)
 portfolio  ─┐                                  /api/public/*  Origin + signed session ─▶ Supabase Postgres (Prisma, pgvector)
 embed      ─┼─ session token (no account) ──▶  SSE chat       per-agent runtime      ─▶ Supabase Storage (files, avatars)
 embed-orb  ─┘                                  /api/voice     WebSocket voice proxy  ─▶ Google Gemini (text, embeddings, Live)
```

All secrets (Gemini key, Supabase secret key, database password) live only in the
backend's `.env`. The Angular apps contain nothing but public URLs and the Supabase
publishable key.

The full HTTP / SSE / WebSocket / embed protocol is in [docs/api-contract.md](docs/api-contract.md).

---

## 1. Prerequisites

- Node.js **22.12+** (developed on Node 24) and npm 11
- A Supabase project (free tier is fine)
- A Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

```bash
npm install
```

## 2. Supabase setup

1. **Keys** — *Project Settings → API Keys*:
   - the **publishable key** (`sb_publishable_…`) goes in the admin app's environment file (step 5);
   - the **secret key** (`sb_secret_…`) goes in the backend `.env` as `SUPABASE_SECRET_KEY`. Never put it in a front-end.
2. **Database connection string** — click **Connect** at the top of the project dashboard →
   *Connection string* → **Session pooler** (port 5432). Replace `[YOUR-PASSWORD]` with the
   database password (forgotten it? *Project Settings → Database → Reset database password*;
   URL-encode special characters). Use it for both `DATABASE_URL` and `DIRECT_URL`.
   The session pooler works on IPv4 networks (the direct connection is IPv6-only unless you
   buy the IPv4 add-on) and suits a long-running API server.
3. **Disable public sign-ups** — *Authentication → Sign In / Providers* → turn off
   **Allow new users to sign up**. The platform has exactly one owner; the backend already
   rejects every user except `OWNER_USER_ID`, but there is no reason to let strangers create
   accounts in your project.
4. **JWT signing keys** — new projects use asymmetric keys (ES256) by default; the backend
   verifies tokens against the project's JWKS endpoint. Only projects still on the legacy
   HS256 secret need `SUPABASE_JWT_SECRET`.
5. **Storage** — nothing to do. On startup the API creates two buckets if they are missing:
   `knowledge-files` (private) and `agent-avatars` (public, images up to 2 MB).

## 3. Backend configuration

```bash
cp apps/backend/api/.env.example apps/backend/api/.env
```

Fill in at least `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
`GEMINI_API_KEY` and `EMBED_SESSION_SECRET`. Every variable is documented in
[apps/backend/api/.env.example](apps/backend/api/.env.example).

## 4. Database

```bash
npm run db:migrate        # = nx run api:prisma-migrate-deploy
```

This applies `prisma/migrations/20261205000000_init`, which:

- enables the `vector` extension (pgvector) for knowledge search;
- creates the tables (`agents`, `agent_configurations`, `agent_deployments`,
  `agent_knowledge_sources`, `knowledge_chunks`, `conversations`, `conversation_messages`,
  `usage_logs`, `activity_logs`, `contact_messages`, `admin_profiles`);
- adds an HNSW index for vector search;
- **enables Row Level Security on every table and revokes access for the `anon` and
  `authenticated` roles**, so the tables cannot be read or written through Supabase's public
  Data API with the publishable key. Only the backend (connecting as the database owner) can
  use them.

`migrate deploy` only applies pending migrations; it never resets or drops data. Check the
state at any time with `npm run db:status`.

To change the schema later: edit `prisma/schema.prisma`, then create a migration with
`npx nx run api:prisma-migrate-create` (this needs `SHADOW_DATABASE_URL` pointing at an
empty, disposable database, and Prisma will ask before touching anything), review the SQL,
and apply it with `npm run db:migrate`.

## 5. Create the owner account

```bash
npm run owner:bootstrap -- --email you@example.com
# or: npx tsx apps/backend/api/src/scripts/bootstrap-owner.ts --email you@example.com --generate-password
```

The script creates the user through the Supabase admin API (works with sign-ups disabled),
marks the email as confirmed, and prints `OWNER_USER_ID=<uuid>`. Put that line in
`apps/backend/api/.env`. Running it again for an existing email just prints the id
(`--reset-password` sets a new password).

Then give the admin app its public Supabase settings in
`apps/frontend/saas-admin/src/environments/environment.ts`:

```ts
supabaseUrl: 'https://your-project-ref.supabase.co',
supabaseAnonKey: 'sb_publishable_…', // publishable key: public by design
```

## 6. Run everything

```bash
npm run dev               # api + all four front-ends
# or individually:
npx nx serve api
npx nx serve saas-admin   # http://localhost:4300 → sign in with the owner account
npx nx serve portfolio-site
npx nx serve embed
npx nx serve embed-orb
```

`GET http://localhost:3000/api/health` shows which integrations are configured
(database, Gemini, storage, auth). The admin app's **System status** page shows the same.

## 7. Using the platform

1. **Create an agent** in the admin (Agents → New agent). Templates only prefill the form.
2. **Instructions / Model / Voice / Appearance** — each tab saves through its own endpoint.
   Models are restricted to the backend's allow-list; the picker shows whether your API key
   can currently see each model.
3. **Knowledge** — add text, FAQs, URLs or files (PDF, DOCX, TXT, MD, CSV, JSON, HTML,
   up to 10 MB). Files are extracted, chunked and embedded in the background; the status
   moves Pending → Processing → Ready (or Failed with a reason). Knowledge belongs to one
   agent only and is never shared between agents.
4. **Playground** — chat with the real runtime (works for inactive agents too) and test voice
   through the actual orb app.
5. **Deployment** — activate the agent, make it public, enable targets:
   - *Portfolio*: shows the agent on the portfolio's AI Solutions section; mark one agent
     as **featured** to power the hero assistant.
   - *Embed* / *Embed Orb*: add the websites allowed to use it (`example.com`,
     `*.example.com`, or a full origin), then copy the install snippet:

   ```html
   <script src="https://embed.your-domain.com/embed-loader.js"
           data-agent-id="AGENT_ID"
           data-api-url="https://api.your-domain.com/api" defer></script>
   ```

## 8. Security model (summary)

- **Admin**: Supabase email/password login. Every `/api/admin` request carries the Supabase
  access token; the backend verifies its signature, issuer and audience, then requires
  `sub === OWNER_USER_ID`. No client-supplied owner ids are trusted. Admin CORS is limited
  to `ADMIN_APP_ORIGINS`.
- **Public widgets**: the loader asks the API for a short-lived signed session token from the
  host page, so the browser-enforced `Origin` header is checked against the agent's allowed
  domains. The token binds agent + deployment + origin + visitor session; chat and voice
  requests are refused without it or from a different origin. Inactive, private or disabled
  agents all return the same "not available" error.
- **Abuse limits**: global and per-route rate limits, message length caps, per-conversation
  message caps, voice session length / concurrency / per-IP limits, body size limits,
  strict DTO validation (unknown fields are rejected), Helmet headers.
- **Prompt isolation**: each request builds the system instruction from that agent's own
  configuration and knowledge only. Visitor messages are never merged into instructions,
  and retrieved knowledge is marked as data, not instructions.
- **URL ingestion** blocks private, loopback and link-local addresses on every redirect hop.
- Origin checks stop *other websites* from embedding an agent in a browser. They cannot stop
  someone calling the API directly with a forged `Origin` from a script; rate limits and caps
  are what bound that cost.

## 9. Build, lint, test

```bash
npm run build             # all projects (development config)
npm run build:prod        # production bundles → dist/apps/...
npm run lint
npm test                  # backend unit tests (vitest)
npx nx e2e api-e2e        # needs a running API (npx nx serve api)
```

## 10. Deploying

**API** — any Node 22.12+ host that supports long-lived HTTP and WebSocket connections
(Render, Railway, Fly.io, a VPS, …):

```bash
npx nx build api --configuration=production   # → dist/apps/backend/api (main.js + package.json)
npx nx run api:prune                           # adds a pruned package-lock.json for `npm ci`
cd dist/apps/backend/api && npm ci --omit=dev && node main.js
```

Set the production environment variables on the host (`NODE_ENV=production` makes
`EMBED_SESSION_SECRET` and the core variables mandatory), set `TRUST_PROXY` when behind a
proxy, and update `PUBLIC_API_URL`, `EMBED_APP_URL`, `EMBED_ORB_APP_URL`,
`ADMIN_APP_ORIGINS` and `PORTFOLIO_ORIGINS` to your real domains. Run
`npm run db:migrate` against production before starting a new version.

**Front-ends** — static hosting (Netlify, Vercel, Cloudflare Pages, S3 + CDN, …) with an SPA
fallback to `index.html`. Before building, edit each app's
`src/environments/environment.prod.ts` (API URL, app URLs, Supabase URL and publishable
key for the admin), then:

```bash
npx nx build <app> --configuration=production  # → dist/apps/frontend/<app>/browser
```

The embed and orb apps must be served from the URLs you configured as `EMBED_APP_URL` /
`EMBED_ORB_APP_URL`, because their loaders and install snippets point there.

## 11. Portfolio content

All portfolio text lives in one typed file:
`apps/frontend/portfolio-site/src/app/shared/data/profile.data.ts`. It was ported from the
previous Next.js portfolio; nothing was invented. Optional fields (project screenshots, live
URLs) are marked with `TODO(owner)` comments.
