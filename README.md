# DIWA AI Agents — portfolio & multi-agent platform

One Nx monorepo containing:

| App | Path | Dev URL | What it is |
| --- | --- | --- | --- |
| `api` | `apps/backend/api` | http://localhost:3000/api | NestJS backend: auth, agents, knowledge, chat and voice, analytics |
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

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are optional. They turn on Gmail, Google Calendar and
Google Sheets: see [Connecting Google](#connecting-google).

## 4. Database

```bash
npm run db:migrate        # = nx run api:prisma-migrate-deploy
```

This applies everything in `prisma/migrations` that is still pending. The first one, `20261205000000_init`:

- enables the `vector` extension (pgvector) for knowledge search;
- creates the tables (`agents`, `agent_configurations`, `agent_deployments`,
  `agent_knowledge_sources`, `agent_integrations`, `agent_model_keys`, `google_accounts`, `knowledge_chunks`, `conversations`, `conversation_messages`,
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

Choose **Agents → New agent**. Enter the basics, personality, instructions and knowledge.
Documents and integrations are optional. The agent starts private and inactive.

The agent opens on **Overview**. The ten tabs let you manage that agent independently.

| Tab | What you can do |
| --- | --- |
| Overview | Check activity, knowledge readiness and where the agent is live. |
| Basics | Edit identity, language, contact details, avatar and appearance. |
| Personality | Set the tone, audience and response style. |
| Instructions | Set the main instructions, rules and fallback. Add or edit knowledge as text, FAQs and web pages. |
| Documents | Upload text-based PDF, Word (.docx), Excel (.xlsx), TXT, Markdown, CSV, JSON or HTML files. Each file can be up to 10 MB. Check processing, retry failed files and remove outdated material. |
| Conversations | Review this agent's chats, voice transcripts and integration actions. |
| Usage | Review monthly totals, input and output tokens, daily activity and individual requests. Choose 7, 30 or 90 days in Manila time and download daily totals as CSV. Includes tests. |
| Integrations | Connect Google Calendar, Gmail and Google Sheets with your Google sign-in, or a custom webhook, n8n, Slack, Notion, GitHub, Jira or HubSpot with their own key. Give the agent directions for when to use each one. |
| Security | Review recent public activity and limits. Manage publishing, allowed websites and installation. |
| AI models | Choose the default Gemini models and voice or connect your own provider account. |

**Try it** runs the last saved settings even when the agent is inactive. Chat, voice and
connected actions use real services. On smaller screens, choose **Show test chat**.

**Provider accounts.** Chat uses the server's Gemini key by default. Under **AI models**,
select **Use my own key** to use OpenAI or Claude for chat, or a Google key for Gemini Live
voice. Saving checks the selection and key format. Send a test message or start a test call
to confirm access. **Use default** removes the saved key for that channel. Duplicating an
agent leaves out its model keys. Keep `EMBED_SESSION_SECRET` stable to decrypt saved keys.

**Knowledge.** Convert older .doc and .xls files to .docx and .xlsx first. Scanned pages
need a text layer. Ready sources supply relevant excerpts to the agent. The server uses
Gemini for embeddings when configured, even with a custom chat provider. Only add information
you are comfortable sharing with the provider and the agent's audience.

To publish, activate the agent, open **Security**, make it public and enable the desired targets.

   - *Portfolio*: shows the agent on the portfolio's AI Solutions section; mark one agent
     as **featured** to power the hero assistant.
   - *Embed* / *Embed Orb*: add the websites allowed to use it (`example.com`,
     `*.example.com`, or a full origin), then copy the install snippet:

   ```html
   <script src="https://embed.your-domain.com/embed-loader.js"
           data-agent-id="AGENT_ID"
           data-api-url="https://api.your-domain.com/api" defer></script>
   ```

### Connecting Google

You sign in with Google once. All your agents can then use the same account.

| App | What the agent can do | Who can use it |
| --- | --- | --- |
| Google Calendar | Find your free times and book a meeting. It checks the time again just before booking. | You and your visitors |
| Gmail | Search, read and summarize your email. It cannot send, delete or change anything. | Only you, in **Try it** |
| Google Sheets | Add expenses, list recent ones, and total them by category or month. | Only you, in **Try it** |

**Set up Google (once).** In the [Google Cloud console](https://console.cloud.google.com/):

1. Create a project, then enable the **Gmail API**, **Google Calendar API** and **Google Sheets API**.
2. Set up the OAuth consent screen (**Google Auth Platform**) and choose **Personal** as the user type.
   In this mode only the Google account that creates the client can connect, and Google does not have
   to review the app. The user type cannot be changed later.
3. With the account whose calendar and email you want to use, create an OAuth client of the type
   **Web application**. Under **Authorized redirect URIs** add exactly:

   ```
   http://localhost:3000/api/admin/google/callback
   ```

4. Put the client's ID and secret in `apps/backend/api/.env` as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`. Run `npm run db:migrate`, then restart the API.

Without these two values the Google cards say **Setup needed**. Everything else keeps working.

**Connect.** Open an agent's **Integrations** tab, choose **Add an integration**, pick a Google app and
click **Connect Google**. Google asks only for what that app needs, and then brings you back to the same
tab. Google Sheets can create an expense sheet for you, or use one you have. For one you have, the first
row needs the headings Date, Amount and Category (Note is optional), and Google asks you to allow access
to all your sheets, because it offers nothing narrower for this.

Good to know:

- **Another Google account** gets an error on Google's own page, which does not lead back here. Return to
  the Integrations tab and choose the account that created the client.
- **Bookings** get a Google Meet link, and are confirmed in the chat only, where the agent gives the visitor the link. Google sends no email, and the visitor is not added as a
  guest. Their name and reason are in the event in your calendar, with an email address or phone
  number only if they offer one.
- **"Reconnect Google"** appears when Google ends the access, for example after you change your Google
  password, remove the app's access, or do not use it for six months.
- **Keep the email agent separate.** An email can contain text that tries to give the agent orders. The
  agent is told to treat it as information only, but do not add apps that send data elsewhere, such as
  Slack or a webhook, to an agent that reads your email.
- **Use a paid Gemini key for email and expenses.** On the unpaid quota, Google's
  [terms](https://ai.google.dev/gemini-api/terms) allow people to review what is sent, and ask you not to
  send personal information.
- The time zone chosen for the calendar is also the agent's own. Without a calendar it is Asia/Manila.

To use Google on your live site, see [Deploying](#10-deploying).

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
- **Integration keys** are encrypted in the database (AES-256-GCM, with a key derived from
  `EMBED_SESSION_SECRET`) and never sent back to the browser. If you change that secret, enter the
  keys again. Calls only go to public HTTPS addresses, each integration stops after 60 uses in an
  hour, and visitors cannot choose where anything is sent.
- **Google access**: the sign-in runs on the server, and Google's redirect is accepted only with a signed
  value that expires after 10 minutes and works once. The token is encrypted like the integration keys and
  never sent to the browser or logged. Gmail and expense tools are given to the model only in the owner's
  **Try it** chat and voice; the widget, orb and portfolio never receive them, whatever a visitor asks.
  Visitors can see free times, never the events behind the busy ones.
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

For Google apps, also:

1. Open your OAuth client in the Google Cloud console and add the live address under **Authorized redirect
   URIs**, next to the local one. It is `PUBLIC_API_URL` followed by `/admin/google/callback`, for example
   `https://api.your-domain.com/api/admin/google/callback`. Google requires HTTPS here.
2. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `PUBLIC_API_URL` on the host. The admin app's address
   has to be in `ADMIN_APP_ORIGINS`, or Google sign-in cannot return to it.
3. If the live site has its own database or `EMBED_SESSION_SECRET`, connect Google again in the live admin app.

Run a single API process. The one-time sign-in value and the lock that prevents double bookings are kept in
its memory.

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
