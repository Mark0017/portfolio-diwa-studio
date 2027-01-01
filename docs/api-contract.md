# DIWA AI Agents — API contract

The NestJS backend (`apps/backend/api`) is the only service the four front-end apps talk to.
Base URL in development: `http://localhost:3000/api`. All bodies are JSON unless noted.
Errors are JSON: `{ "statusCode": number, "message": string | string[], "code"?: string }`.

| App | Dev URL | Talks to |
| --- | --- | --- |
| portfolio-site | http://localhost:4200 | `/public/*` |
| saas-admin | http://localhost:4300 | `/admin/*` (owner JWT) + voice WS (admin token) |
| embed (chat widget) | http://localhost:4400 | `/public/*` with a session token |
| embed-orb (voice) | http://localhost:4500 | `/public/*` + voice WS with a session token |

---

## 1. Admin API (`/admin/*`)

Every request, except Google's redirect to `/admin/google/callback`, needs `Authorization: Bearer <Supabase access token>` of the **owner** account
(the backend compares the token's `sub` with `OWNER_USER_ID`).
`401` = not signed in / expired, `403` = signed in but not the owner, `503` = auth not configured.

### Session
- `GET /admin/me` → `{ userId, email, displayName, isOwner: true, lastLoginAt }`

### Models & voices (for form options)
- `GET /admin/models` →
```ts
{
  text: ModelInfo[]; live: ModelInfo[];
  defaultTextModel: string; defaultLiveModel: string;
  voices: { name: string; style: string }[];
  languages: { code: string; label: string }[];   // accepted values of an agent's `language`
  geminiConfigured: boolean;
  chatProviders: { id: 'openai' | 'anthropic'; label: string; models: string[] }[];
}
interface ModelInfo {
  id: string; label: string; kind: 'text' | 'live'; stage: 'stable' | 'preview';
  description: string;
  thinkingLevels: ('MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH')[];
  defaultThinkingLevel: string | null;
  supportsSampling: boolean;          // show temperature only when true
  supportsLanguageCode?: boolean;
  available: boolean | null;          // null = unknown (Gemini not configured / list failed)
}
```

### Agents
- `GET /admin/agents?search=&status=ACTIVE|INACTIVE&category=&page=1&pageSize=20&sort=updatedAt|createdAt|name`
```ts
{ items: AgentSummary[]; total: number; page: number; pageSize: number; totalPages: number }
interface AgentSummary {
  id: string; name: string; slug: string; description: string | null; avatarUrl: string | null;
  category: string | null; status: 'ACTIVE' | 'INACTIVE'; model: string | null;
  voiceEnabled: boolean; primaryColor: string | null;
  deployment: { isPublic: boolean; portfolio: TargetStatus; embed: TargetStatus; orb: TargetStatus };
  counts: { knowledgeSources: number; conversations: number };
  createdAt: string; updatedAt: string;
}
type TargetStatus = 'live' | 'agent-inactive' | 'not-public' | 'disabled' | 'no-domains' | 'voice-disabled';
```
- `GET /admin/agents/categories` → `string[]`
- `POST /admin/agents` body `CreateAgent` → `AgentDetail` (201)
- `GET /admin/agents/:id` → `AgentDetail`
- `PATCH /admin/agents/:id` body `UpdateAgent` (basic info) → `AgentDetail`
- `PATCH /admin/agents/:id/config` body `UpdateConfig` → `AgentDetail`
- `PATCH /admin/agents/:id/deployment` body `UpdateDeployment` → `AgentDetail`
- `POST /admin/agents/:id/status` body `{ status: 'ACTIVE' | 'INACTIVE' }` → `AgentDetail`
- `PATCH /admin/agents/:id/model-key` body `ModelKey` → `AgentDetail`
- `POST /admin/agents/:id/duplicate` → `AgentDetail` of the copy (inactive, private, knowledge and integrations copied, model keys omitted)
- `POST /admin/agents/:id/avatar` multipart field `file` (PNG/JPEG/WebP/GIF ≤ 2 MB) → `{ avatarUrl }`
- `DELETE /admin/agents/:id` → 204 (deletes config, knowledge, files, integrations, conversations, usage)

```ts
interface UpdateAgent {
  name?: string; slug?: string /* a-z0-9 and dashes */; description?: string | null;
  avatarUrl?: string | null; category?: string | null; useCase?: string | null;
  features?: string[] /* ≤ 20 */; status?: 'ACTIVE' | 'INACTIVE';
  language?: string | null;       // one of GET /admin/models languages[].code, for chat and voice; null = match the visitor
  contactName?: string | null; contactEmail?: string | null; // admin-only, never in /public responses or prompts
}
// Anything left out of config/deployment uses the server's defaults: the default text model, voice on,
// DIWA colours, inactive and not published anywhere.
interface CreateAgent extends UpdateAgent { name: string; config?: UpdateConfig; deployment?: UpdateDeployment }

interface UpdateConfig {
  systemInstructions?: string; personality?: string | null; tone?: string | null;
  responseStyle?: string | null; primaryObjective?: string | null; audience?: string | null;
  conversationBehavior?: string | null; greetingMessage?: string | null; fallbackResponse?: string | null;
  rules?: string | null; additionalInstructions?: string | null;
  model?: string;                 // must be one of GET /admin/models text[].id
  thinkingLevel?: string | null;  // must be in the model's thinkingLevels
  temperature?: number | null;    // 0–2, only applied when model.supportsSampling
  maxOutputTokens?: number | null;// 64–65536
  historyLimit?: number;          // 0–100 previous messages sent as context
  voice?: Partial<VoiceSettings>;
  appearance?: Partial<AppearanceSettings>;
}
interface VoiceSettings {
  enabled: boolean; liveModel: string; voiceName: string;
  speakGreeting: boolean; greetingText: string | null; allowInterruptions: boolean;
  startSensitivity: 'DEFAULT' | 'LOW' | 'HIGH'; endSensitivity: 'DEFAULT' | 'LOW' | 'HIGH';
  silenceDurationMs: number | null /* 200–3000 */; maxSessionMinutes: number /* 1–15 */;
  showTranscript: boolean; voiceInstructions: string | null;
}
interface AppearanceSettings {
  displayName: string | null; primaryColor: string /* #hex */; secondaryColor: string;
  theme: 'light' | 'dark' | 'auto'; background: string | null /* #hex */;
  bubbleStyle: 'rounded' | 'soft' | 'square'; position: 'bottom-right' | 'bottom-left';
  size: 'compact' | 'standard' | 'large'; launcherLabel: string | null; welcomeMessage: string | null;
  showBranding: boolean; brandingText: string | null; orbStyle: 'aurora' | 'pulse' | 'minimal';
}
interface UpdateDeployment {
  isPublic?: boolean; portfolioEnabled?: boolean; portfolioFeatured?: boolean /* hero assistant, max one agent */;
  embedEnabled?: boolean; orbEnabled?: boolean; allowAllDomains?: boolean;
  allowedDomains?: string[]; // "example.com", "*.example.com" or "https://example.com:8443"
  settings?: { maxMessagesPerConversation?: number | null; portfolioCtaLabel?: string | null };
}

interface AgentDetail {
  id; name; slug; description; avatarUrl; category; useCase; features: string[];
  language: string | null; contactName: string | null; contactEmail: string | null;
  status: 'ACTIVE' | 'INACTIVE'; createdAt; updatedAt;
  config: Required<UpdateConfig> & { voice: VoiceSettings; appearance: AppearanceSettings; updatedAt: string };
  deployment: { isPublic; portfolioEnabled; portfolioFeatured; embedEnabled; orbEnabled; allowAllDomains;
                allowedDomains: string[]; settings: { maxMessagesPerConversation: number | null; portfolioCtaLabel: string | null }; updatedAt };
  modelInfo: ModelInfo | null; modelAllowed: boolean;
  modelKeys: { channel: 'TEXT' | 'VOICE'; provider: 'openai' | 'anthropic' | 'google'; model: string | null }[];
  targets: { portfolio: TargetStatus; embed: TargetStatus; orb: TargetStatus };
  stats: { knowledgeSources: number; knowledgeReady: number; conversations: number; messages: number };
  install: { apiUrl; embedScriptUrl; orbScriptUrl; embedSnippet: string; orbSnippet: string; embedPreviewUrl; orbPreviewUrl };
}
```
Public availability rule: `status = ACTIVE` **and** `deployment.isPublic` **and** the target's
`*Enabled` flag, and (embed/orb) `allowAllDomains` or at least one allowed domain; the orb also
needs `config.voice.enabled`.

### Model keys

```ts
type ModelKey =
  | { channel: 'TEXT'; provider: 'openai' | 'anthropic'; model: string; apiKey?: string }
  | { channel: 'VOICE'; provider: 'google'; apiKey: string }
  | { channel: 'TEXT' | 'VOICE'; provider: 'default' };
```

Choose a chat model from `chatProviders`. A new connection requires a key.
Omit `apiKey` to reuse a saved key when switching chat models with the same provider.
Voice uses the live model in `config.voice`. The API returns only provider and model metadata.
Choosing `default` deletes the channel's override and restores the server's Gemini account.
Provider access is checked on the next request.

### Knowledge (per agent, isolated)
Base: `/admin/agents/:agentId/knowledge`
- `GET /` → `KnowledgeSource[]`
- `POST /text` `{ name, content }` → `KnowledgeSource` (201)
- `POST /faq` `{ name, items: { question, answer }[] }`
- `POST /url` `{ url, name? }`
- `POST /file` multipart: `file` (pdf, docx, xlsx, txt, md, csv, json, html ≤ 10 MB), optional `name`
- `GET /:sourceId` → `KnowledgeSource` incl. `content` (TEXT) / `items` (FAQ)
- `PATCH /:sourceId` `{ name?, enabled?, content? (TEXT), items? (FAQ), url? (URL) }` — content changes re-ingest
- `POST /:sourceId/reprocess`
- `DELETE /:sourceId` → 204
- `POST /search` `{ query }` → `{ mode: 'none'|'full'|'semantic'|'keyword', results: { sourceId, sourceName, score: number|null, content }[] }`

```ts
interface KnowledgeSource {
  id; agentId; name; type: 'TEXT' | 'FAQ' | 'FILE' | 'URL';
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED'; enabled: boolean;
  sourceUrl: string | null; mimeType: string | null; fileSize: number | null; fileName: string | null;
  errorMessage: string | null; chunkCount: number; charCount: number;
  embedded: boolean | null; warning: string | null; pageTitle: string | null;
  processedAt: string | null; createdAt; updatedAt;
  content?: string | null; items?: { question: string; answer: string }[] | null;
}
```
Ingestion runs in the background: poll `GET /` every few seconds while any source is PENDING/PROCESSING.

### Integrations (apps an agent can act in)
- `GET /admin/integration-providers` → `IntegrationProvider[]` (what can be connected, and which fields it needs)
- `POST /admin/integration-providers/:provider/check` `{ settings }` → 204, or 400 with what is wrong; contacts nobody
- `POST /admin/integration-providers/:provider/test` `{ settings }` → `{ ok, message }`; tries the connection
- `GET /admin/agents/:agentId/integrations` → `Integration[]`
- `POST /admin/agents/:agentId/integrations` `{ provider, settings, name?, whenToUse?, enabled? }` → `Integration` (201), at most 10 per agent
- `PATCH /admin/agents/:agentId/integrations/:id` `{ name?, whenToUse?, enabled?, settings? }` — a blank secret keeps the saved one
- `POST /admin/agents/:agentId/integrations/:id/test` `{ settings? }` → `{ ok, message }`
- `DELETE /admin/agents/:agentId/integrations/:id` → 204

```ts
interface IntegrationProvider {
  id: 'googlecalendar' | 'gmail' | 'googlesheets' | 'webhook' | 'n8n' | 'slack' | 'notion' | 'github' | 'jira' | 'hubspot';
  name; category; icon; summary; setup; whenToUse: string; testNote: string | null;
  google: GoogleAccess | null;        // what it needs from the connected Google account
  ownerOnly: boolean;                 // offered in the admin playground only, never to visitors
  fields: {
    key; label; hint; placeholder; default: string; secret: boolean; optional: boolean;
    type: 'text' | 'select' | 'time' | 'days' | 'timezone' | 'calendar';
    options: { value; label: string; google?: GoogleAccess }[];  // an option can need more access than the app
    when: { key; is: string } | null; // only applies while another field has this value
    managed: boolean;                 // filled in by the server; do not send it
  }[];
}
interface Integration {
  id; provider; name; whenToUse; enabled: boolean;
  settings: Record<string, string>;   // without secrets
  savedSecrets: string[];             // keys of the secrets that are stored
  needsSetup: boolean;                // the stored keys can no longer be read: enter them again
  lastUsedAt: string | null; lastError: string | null; createdAt; updatedAt;
}
```
Webhooks (`webhook`, `n8n`) receive a POST with
`{ event: 'agent.action', agent: { id, name }, conversationId, request, visitor: { name, email, phone }, sentAt }`
(`event: 'agent.test'` for a test) and, when a secret is set, the header `X-Agent-Secret`. The agent may use the text they reply with.
Assistant messages list what was done in `metadata.actions: { name, ok }[]`.

An integration can give the agent several tools: `googlecalendar_find_times`, `googlecalendar_book`,
`gmail_search`, `gmail_read`, `googlesheets_add_expense`, `googlesheets_list_expenses`,
`googlesheets_total_expenses`. The other apps have one tool each. Tools of `ownerOnly` apps exist only in
the admin playground (chat §1 and voice §6); the public chat and voice endpoints never offer them.

### Google account (one, shared by all agents)
- `GET /admin/google` → `GoogleStatus`
- `POST /admin/google/connect` `{ agentId, access: GoogleAccess }` → `{ url }`; send the browser to `url`. 503 when Google is not set up
- `GET /admin/google/calendars` → `{ id, name, primary }[]` (`id` is `primary` for the main calendar)
- `DELETE /admin/google` → `{ revoked }`; `false` when Google could not be told, so the access has to be removed there by hand
- `GET /admin/google/callback` — Google's redirect. The only `/admin` route without a token: it needs the signed,
  single-use `state` from `connect` (10 minutes). Answers 302 to
  `<admin app>/agents/:agentId/integrations?google=<result>&access=<access>`, or 400 when the state was not made here.
  `result`: `connected`, `missing` (not every permission was allowed), `denied`, `wrong-account`, `expired`, `failed`

```ts
type GoogleAccess = 'calendar' | 'gmail' | 'sheets' | 'all-sheets';  // all-sheets: a sheet the owner already has
interface GoogleStatus {
  configured: boolean; missing: string[];   // names of the server variables that are not set
  account: { email; needsReconnect: boolean; access: GoogleAccess[]; connectedAt } | null;   // never the tokens
}
```

### Playground (saved provider and settings, works for inactive agents)
- `POST /admin/agents/:agentId/playground/chat` `{ message, conversationId? }` → **SSE stream** (see §3)

### Conversations
- `GET /admin/conversations?agentId=&source=PORTFOLIO|EMBED|EMBED_ORB|PLAYGROUND&channel=TEXT|VOICE&page=&pageSize=`
  → `{ items: { id, agent: { id, name, avatarUrl }, source, channel, origin, messageCount, preview, lastMessageAt, createdAt }[], total, page, pageSize, totalPages }`
- `GET /admin/conversations/:id` → `{ id, agent, source, channel, origin, userAgent, messageCount, createdAt, lastMessageAt, messages: { id, role: 'USER'|'ASSISTANT', content, metadata, createdAt }[], usage: { totalTokens, audioSeconds } }`
- `DELETE /admin/conversations/:id` → 204

### Analytics

- `GET /admin/agents/:id/usage?days=30&page=1` accepts 7, 30 or 90 Manila calendar days.
  Returns `selected` totals, `daily`, `byType`, `bySource`, `hours`, `month` (current and previous),
  `lifetime` and `history` with `page` and `pageSize` (15). Usage includes test activity.
  Totals include requests, failures, voiceMs, inputTokens, outputTokens and totalTokens.
  History lists the model, source, tokens, latency and outcome of each recorded request.
- `GET /admin/agents/:id/security?days=7` accepts 1, 7 or 30 days. Returns public request
  counts (`chat`, `voice`, `failed`), up to 15 `recent` requests with origin and device when
  available, and the server's `maxMessages` and `maxVoiceSeconds` limits. Excludes playground activity.
- `GET /admin/analytics/overview?days=14` →
```ts
{
  agents: { total; active; inactive };
  conversations: { total; last7Days; previous7Days; voice };
  messages: { total }; tokens: { total; last30Days };
  bySource: Partial<Record<'PORTFOLIO'|'EMBED'|'EMBED_ORB'|'PLAYGROUND', number>>;
  perAgent: { agentId; name; status; conversations; messages; tokens }[];
  daily: { date: 'YYYY-MM-DD'; conversations; messages }[];
  recentConversations: ConversationListItem[];
  recentActivity: { id; action; entityType; entityId; summary; createdAt }[];
  unreadContactMessages: number;
}
```

### Contact inbox
- `GET /admin/contact-messages?page=&pageSize=` → `{ items: { id, name, email, subject, message, origin, readAt, createdAt }[], total, unread, page, pageSize, totalPages }`
- `PATCH /admin/contact-messages/:id` `{ read: boolean }`
- `DELETE /admin/contact-messages/:id` → 204

---

## 2. Public API (`/public/*`) — no account needed

### Portfolio
- `GET /public/portfolio/agents` → `PortfolioAgent[]` (featured first)
```ts
interface PortfolioAgent {
  id; name; displayName; slug; description; avatarUrl; category; useCase; features: string[];
  capabilities: string[]; greeting: string | null;
  appearance: { primaryColor; secondaryColor; orbStyle };
  featured: boolean; voiceEnabled: boolean; ctaLabel: string | null;
  embedAvailable: boolean; orbAvailable: boolean;
}
```
- `POST /public/contact` `{ name, email, subject?, message, website: '' /* honeypot, keep empty */ }` → `{ ok: true }`
  (only accepted from PORTFOLIO_ORIGINS; 3 per 10 minutes per IP)

### Visitor sessions
- `POST /public/agents/:agentId/session` `{ deployment: 'portfolio'|'embed'|'orb', sessionId? }`
  Must be called **from the page that hosts the agent** — the browser's `Origin` header is checked
  against the agent's deployment (allowed domains; PORTFOLIO_ORIGINS for `portfolio`).
  → `{ token, expiresAt, sessionId, agent: PublicAgent }`
  Errors: `404 AGENT_UNAVAILABLE` (missing/inactive/private/disabled), `403 DOMAIN_NOT_ALLOWED`.
```ts
interface PublicAgent {
  id; name; displayName; description; avatarUrl; category; greeting: string | null;
  appearance: AppearanceSettings;
  voice: { enabled; showTranscript; speakGreeting; maxSessionMinutes };
  deployment: 'portfolio' | 'embed' | 'orb';
  limits: { maxMessageChars: number; maxMessagesPerConversation: number };
  updatedAt: string;
}
```
- `GET /public/session/agent` (Bearer session token) → latest `PublicAgent`

### Chat (Bearer session token)
- `POST /public/chat/stream` `{ message, conversationId? }` → **SSE stream** (§3)
- `POST /public/chat` `{ message, conversationId? }` → `{ conversationId, messageId, text, fallback }`

Session token errors: `401 SESSION_REQUIRED | SESSION_EXPIRED` (create a new session), `403 ORIGIN_MISMATCH`.
Limits: `400 MESSAGE_TOO_LONG`, `429 CONVERSATION_LIMIT` (start a new conversation), `429` rate limit (20 messages/min/IP).

---

## 3. Streaming chat (SSE over POST)

Use `fetch` with `Accept: text/event-stream` and read `response.body` (EventSource cannot POST).
If the response is not `200 text/event-stream`, read it as a JSON error. Events (`event: <name>\ndata: <json>\n\n`):

| event | data |
| --- | --- |
| `start` | `{ type, conversationId }` — keep it and send it with the next message |
| `delta` | `{ type, text }` — append to the assistant message |
| `error` | `{ type, code, message }` — upstream failure after partial output |
| `done` | `{ type, conversationId, messageId, text, fallback, usage: { inputTokens, outputTokens, totalTokens }, model, knowledge: { mode, sources: { name, score }[] }, latencyMs }` |
| `ping` | `{}` keep-alive, ignore |

---

## 4. Voice WebSocket — `ws(s)://<api-host>/api/voice`

Only accepted from the platform's own origins (portfolio, admin, embed, orb apps).
1. Client sends JSON `{ "type": "start", "token": "<session token>" }` (deployment `orb` or `portfolio`),
   or from the admin playground `{ "type": "start", "adminToken": "<supabase access token>", "agentId": "<id>" }`.
2. Server replies `{ type: 'ready', conversationId, agent: { id, name }, audio: { inputSampleRate: 16000, outputSampleRate: 24000, encoding: 'pcm16le', channels: 1 }, maxSessionSeconds, showTranscript }`.
3. Client streams **binary** frames: raw PCM16 little-endian mono 16 kHz (e.g. 20–100 ms each).
4. Server streams **binary** frames: raw PCM16 little-endian mono 24 kHz — queue and play in order.

Client → server JSON: `{type:'end-audio'}` (mic paused), `{type:'text', text}` (typed during the call, answered aloud), `{type:'stop'}`, `{type:'ping'}`.
A typed message cuts the agent short (the server sends `interrupted`), unless the agent's `allowInterruptions` is off: then it is answered once the agent has finished.
Server → client JSON:
- `{ type: 'transcript', role: 'user' | 'assistant', text }` — incremental pieces, append per turn
- `{ type: 'interrupted' }` — visitor barged in: stop playback and clear the queue immediately
- `{ type: 'turn-complete' }`
- `{ type: 'tool', name: 'search_knowledge' | 'action' }` — agent is looking something up or doing something (show "processing")
- `{ type: 'error', code, message }` — e.g. `SESSION_LIMIT`, `SESSION_EXPIRED`, `VOICE_DISABLED`, `AGENT_UNAVAILABLE`, `UPSTREAM`
- `{ type: 'closed', reason }`, `{ type: 'pong' }`

The server's voice activity detection decides turns; the client only streams audio continuously.
Close codes: 4400 no start, 4403 not authorized, 4408 time limit, 4500 start failed.

---

## 5. Embed loader protocol (host page ⇄ iframe)

Install snippet (generated per agent in the admin):
```html
<script src="https://EMBED_APP/embed-loader.js" data-agent-id="AGENT_ID" data-api-url="https://API/api" defer></script>
<script src="https://ORB_APP/orb-loader.js"     data-agent-id="AGENT_ID" data-api-url="https://API/api" defer></script>
```
Optional attributes: `data-deployment="portfolio"` (used by the portfolio), `data-position="bottom-left"`,
`data-auto-open="true"`. A loader whose own `<script>` tag has `data-agent-id` initialises itself.

JS API (identical shape for both loaders):
```ts
interface LoaderOptions {
  agentId: string;
  apiUrl: string;                       // e.g. https://api.example.com/api
  deployment?: 'embed' | 'orb' | 'portfolio';   // default 'embed' (Diwa) / 'orb' (DiwaOrb)
  position?: 'bottom-right' | 'bottom-left';    // default: agent appearance.position
  autoOpen?: boolean;                   // open the panel as soon as it is ready
}
window.Diwa    = { init(o: LoaderOptions): Promise<void>; open(): void; close(): void; destroy(): void };
window.DiwaOrb = { init(o: LoaderOptions): Promise<void>; open(): void; close(): void; destroy(): void };
```
Only one widget (and one orb) exists per page; call `destroy()` before `init()` to switch agents.
The iframes use their own build-time `environment.apiUrl` for API calls.

1. The loader (running on the host page) calls `POST {apiUrl}/public/agents/{id}/session` — the
   browser sets `Origin` to the host site, which the API validates.
2. It creates the iframe `EMBED_APP/?agentId=…&parentOrigin=<host origin>#token=<token>` (token in
   the fragment: never sent to servers or in Referer). The iframe reads and clears the fragment.
3. iframe → parent `postMessage` (parent verifies `event.origin === EMBED origin`):
   - `{ type: 'DIWA_READY', width, height }` — closed launcher size
   - `{ type: 'DIWA_RESIZE', state: 'open'|'closed', width, height }`
   - `{ type: 'DIWA_TOKEN_REQUEST' }` — session expired; loader re-creates the session
4. parent → iframe (iframe verifies `event.origin === parentOrigin`):
   - `{ type: 'DIWA_TOKEN', token, expiresAt }` / `{ type: 'DIWA_ERROR', code, message }`
   - `{ type: 'DIWA_OPEN' }` / `{ type: 'DIWA_CLOSE' }`
The orb uses the same messages with prefix `DIWA_ORB_` and `allow="microphone; autoplay"`.

## 6. Admin voice playground (saas-admin ⇄ embed-orb iframe)

The admin tests voice with the real orb UI: it embeds `ORB_APP/playground?agentId=<id>`.
- orb → admin: `{ type: 'DIWA_ORB_PLAYGROUND_READY' }` posted to each origin in the orb's
  `environment.adminOrigins` (non-matching targets are dropped by the browser).
- admin → orb (on iframe `load`, on READY, and whenever Supabase refreshes the session):
  `{ type: 'DIWA_ORB_ADMIN_TOKEN', token: <supabase access token>, agentId }` with
  targetOrigin = the orb origin. The orb accepts it only from `environment.adminOrigins`.
- The orb then opens the voice socket with `{ type: 'start', adminToken, agentId }` when the
  owner presses start. Optional orb → admin events: `{ type: 'DIWA_ORB_STATE', state }`,
  `{ type: 'DIWA_ORB_TRANSCRIPT', role, text }`.
