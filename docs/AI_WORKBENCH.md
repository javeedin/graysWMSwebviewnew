# Fusion Client Workbench — an organisational AI client

**Status:** design, nothing built yet · **Date:** 23 October 2026 · **Working name:** Fusion Client Workbench (the client) and Fusion Client Gateway (the server)

A LibreChat-class chat client for a whole company, with Claude, Gemini or OpenAI keys in the background, every user signed in, every call monitored, one shared knowledge base, and the governed Oracle Fusion / WMS tools of this repository behind it. This document describes what it is, what it reuses from the code base, the architecture, the feature set, the data model, the APIs, the security model, the delivery phases and the open decisions.

It is written so that it serves both roads discussed on 20–23 October 2026:

- **Build**: our own client with LibreChat parity on the generic chat and our vertical layer on top.
- **Integrate**: LibreChat (or Open WebUI) as the client, with our Gateway behind it. The Gateway chapters (6, 7, 9, 10) are the same in both roads; only chapter 5 (the client) differs.

---

## 1. Why

What we saw at a client: many people on Claude Desktop, several with their own MCP servers. It works, and nobody can see any of it. Every user holds their own keys and credentials, nothing is audited, nothing learned by one person reaches another, a model update silently changes answers, and a tool that writes to Fusion is one careless prompt away from doing so.

What we have in this repository: the AI Hub (multi-provider router, usage ledger, evals, LangGraph agents), the AI Agent (specialists, a tool catalogue with policies, approval cards, rich output, voice, camera, code runner, vision), the control plane (kill switch, inbox, audit), the Knowledge tab, the Fusion Model MCP server with per-login tokens. Everything an organisational client needs for governance already exists in some form; what does not exist is the shared server and the shared client around it.

What the market sells (see `Fusion-Client-AI-strategy-notes-2026-10-23.pdf`, section 5): generic organisational clients (LibreChat, Open WebUI), key gateways (LiteLLM, Portkey), MCP gateways and registries, the vendors' enterprise editions, enterprise AI work platforms. Nobody sells a **governed operations layer for Oracle Fusion and warehouse work**: tools whose writes are verified, approvals tied to business processes, unattended agents, Fusion knowledge with a workflow, evals on the real pod. That layer is the product; the client is how people reach it.

## 2. Goals and non-goals

**Goals**

1. One sign-in per person, one server per company, keys and credentials never on a laptop.
2. Every model call and every tool call attributed to a person, audited with cost, subject to the kill switch and to policies per login and per tool.
3. One company knowledge base with a propose / approve / reject workflow and corrections that reach everyone the same day.
4. Writes to business systems verified on re-read and reported on evidence.
5. The generic chat experience people expect from LibreChat or Claude Desktop: conversations, agents, files, tools, voice, artifacts, search.
6. Two faces on the same server: our client, and an MCP + OpenAI-compatible gateway for any other client (Claude Desktop, LibreChat, Open WebUI, Claude Code, Copilot Studio).
7. Runs on what our customers have: a Windows Server (or Linux), Oracle Autonomous Database (the APEX database) as the system of record.

**Non-goals**

- Out-polishing Claude Desktop on personal productivity (long-form writing, browser control, computer use).
- Replacing the WMS desktop application. The Workbench is a companion; desktop-only tools (printers, devices, local files, Windows hardware) stay in the desktop app and are shown as such.
- Multi-tenant SaaS in version 1. One company per deployment.

## 3. Personas

| Persona | Typical ask | Needs |
|---|---|---|
| Warehouse supervisor | "Which orders of tomorrow have no picker? Interface the failed MRA ones." | Cards, grids, approvals in the chat, phone approval, the desktop app one click away |
| Finance controller | "Why did opex jump in September? Draft the variance note." | Statements and numbers that match Finance Lens, the Finance skills, Excel out |
| Sales / credit control | "Who is late paying and what did we last agree with them?" | Debtors and CRM tools, call-back actions, statements |
| Fusion functional consultant | "Write the SQL for open AP invoices by supplier site and save it." | Fusion SQL dry run / run, dictionary tools, knowledge, saved queries |
| Everyone | "Summarise this PDF", "translate", "draft a reply" | A good general chat with files, the company's chosen models |
| AI admin | "Who used what, what did it cost, what is failing, what should we teach next?" | Admin console: users, roles, policies, budgets, audit, knowledge gaps, evals |

## 4. Architecture

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  Clients                                                                      │
│  Workbench web client (browser)   WMS desktop app (WebView2, AI Agent page)   │
│  Claude Desktop / LibreChat / Open WebUI / Claude Code  (via the Gateway)     │
└───────────────┬───────────────────────────┬───────────────────┬──────────────┘
                │ HTTPS + SSE               │ host relay        │ MCP (HTTP) / OpenAI-compatible
┌───────────────▼───────────────────────────▼───────────────────▼──────────────┐
│  Fusion Client Gateway  (ai-hub promoted to a shared service, FastAPI)        │
│  auth (OIDC / Entra ID, app-login mapping, API tokens)                        │
│  conversations · agents (LangGraph) · specialists · tool catalogue            │
│  MCP client (external servers)  ·  MCP server (our tools)  ·  /v1/chat/compl. │
│  router (providers, data classes, budgets) · usage · evals · knowledge · jobs │
│  control plane: kill switch · policies · approval cards · inbox · audit       │
└──────┬───────────────┬──────────────────┬───────────────────┬────────────────┘
       │               │                  │                   │
┌──────▼──────┐ ┌──────▼───────┐ ┌────────▼────────┐ ┌────────▼────────────────┐
│ Oracle ADB  │ │ Executors    │ │ Model providers │ │ Secrets                 │
│ (APEX DB)   │ │ Python: Fusion│ │ Anthropic       │ │ Credential Manager /    │
│ WMS_AI_*    │ │ SQL runner,  │ │ Bedrock, Claude │ │ OCI Vault / HashiCorp   │
│ WMS_AIW_*   │ │ APEX gateway │ │ on AWS, NVIDIA, │ │ (service account)       │
│ knowledge,  │ │ .NET service:│ │ Google, OpenAI, │ │                         │
│ audit, …    │ │ Fusion Model,│ │ Azure, local    │ │                         │
│             │ │ MRA, BIP     │ │                 │ │                         │
│             │ │ Desktop host:│ │                 │ │                         │
│             │ │ printers,    │ │                 │ │                         │
│             │ │ devices      │ │                 │ │                         │
└─────────────┘ └──────────────┘ └─────────────────┘ └─────────────────────────┘
```

### 4.1 The one architectural change

Today the AI Hub installs **per PC** (`C:\fusion\ai-hub`, bound to 127.0.0.1) and the WMS desktop host relays the page's calls to it with a token kept in the host. The Workbench needs the **same code as one shared service**: one FastAPI process (two or more behind IIS or nginx for HA) on a server, Oracle as its store instead of SQLite, SSO in front, per-user tokens for the desktop hosts and for other clients.

Nothing in the hub forbids this. Conversations are already per app login (`X-App-User`), the kill switch and audit are already checked server-side on the relay path, and the pipeline server already shows a Python service running as a Windows service with its secrets in the Credential Manager of the service account.

### 4.2 What is reused, file by file

| Workbench part | Exists today | Change needed |
|---|---|---|
| Model router, providers, data classes, budgets, prices | `ai-hub/ai_hub/gateway.py`, `providers.py`, `usage.py` | Add Google, OpenAI, Azure, Ollama providers; usage ledger to Oracle |
| Agent graph, specialists, routing, tools, interrupts | `ai-hub/ai_hub/agents/assistant.py`, `catalog.py`, `demo_planner.py` | Tools that today run in the page or the host get server executors (4.3) |
| Threads, events, memory, jobs, feedback | `ai-hub/ai_hub/db.py` (SQLite, versioned migrations) | Oracle backend behind the same store interface; SSE for live events |
| Evals | `ai-hub/ai_hub/agents/evals.py`, `WMS_AIHUB_EVALS` | Nightly golden-question runs; regression alerts |
| Voice (STT / TTS / Whisper / Piper / Foundry) | `ai-hub/ai_hub/voice.py` | Unchanged; browser microphone instead of the WebView |
| Phone calls | `ai-hub/ai_hub/phone.py` | Unchanged; the pending-call poller moves into the server |
| Kill switch, policies, approvals, inbox, audit | `classes/AiControl.cs`, `classes/Form1_AiGuard.cs`, `classes/ClaudeCliService.cs` (`PolicyAsync`), tables `WMS_AI_CONTROL`, `WMS_AI_INBOX`, `WMS_AI_AUDIT` | Port the policy resolution and card registry to Python against the same tables; the desktop keeps working unchanged |
| Users, modules, access | `Home/access.js`, `WMS_APP_MODULES`, `WMS_USER_MODULE_ACCESS`, `WMS_USER_ACCESS_LOG` | Roles and tool policies added beside module access; SSO identity mapped to the app login |
| Knowledge | `fusionsql/knowledge-engine.js`, `WMS_FUSION_KNOWLEDGE` | Generalised to every module (`scope` column), server-side selection, a document store for uploaded files |
| Fusion SQL execution on a server | `pipeline-server/pipeline_server/fusion.py` (Python port of the BIP runner) | Lift into the Gateway as the Fusion executor; the same dry-run guard as the Agent |
| APEX gateway access from Python | `pipeline-server/pipeline_server/control.py` (`OracleControlStore`, python-oracledb) | Reuse for the Oracle store |
| .NET executor with tokens acting as app logins | `engine/FusionModel.Server` (ASP.NET Core, Windows service, `/mcp`, `TokenStore`) | Extend as the Fusion Client Server: Fusion Model, MRA batch, BIP runs |
| Rich output, cards, grids, result tabs | `aiagent/format.js`, `aiagent/core.js`, `aiagent/results.js` | Transport adapter: HTTP + SSE instead of WebView IPC (the embed shim in `aiagent/embed.js` is the precedent) |
| Code runner | `classes/CodeRunner.cs` (desktop) | Server-side sandbox (container or job object) for the web client; desktop keeps local runtimes |
| Vision | `classes/VisionCv.cs` warm worker | Same Python script as a server worker; camera from the browser |
| Hybrid search for catalogues | `engine/FusionModel/Ai/Catalog.cs` (BM25 + trigram + Voyage) | Pattern for document search; Oracle AI Vector Search for embeddings |
| MCP server with per-login tokens | `engine/FusionModel/Ai/McpHandler.cs`, `FusionModel.Mcp` | Template for the Gateway's MCP server face |

### 4.3 Tool execution tiers

Every tool in the catalogue declares where it runs. Today: `hub`, `host`, `page`. The Workbench adds the server executors and keeps the tiers honest:

| Tier | Runs in | Examples | In the web client |
|---|---|---|---|
| hub | the Gateway process | remember, handoff, schedule_job, knowledge lookup, saved queries | yes |
| fusion | Gateway Python executor (runner report, REST) | fusion_sql_dry_run, fusion_sql_run, REST GET, dictionary tools | yes |
| apex | Gateway Oracle executor | WMS trips, pipelines, debtors, CRM reads, db_write with policy | yes |
| dotnet | Fusion Client Server (.NET) | Fusion Model evaluate / search, MRA batch, BIP run, Finance DuckDB reads | yes, when the service is installed |
| desktop | the WMS host on the user's PC | print, printers, devices, local files, hardware, Windows settings | only when the conversation is open inside the desktop app; otherwise the tool is listed as *desktop only* |
| page | the client | show_chart, format_result, render, grid, camera, open_page | yes (the web client implements the same page tools) |

A tool's **policy key** stays the same across tiers, so a policy written for the desktop applies in the web client.

### 4.4 Streaming and live events

The desktop page polls `/agent/threads/{id}/events`. The web client needs Server-Sent Events: one `GET /v1/threads/{id}/stream` per open conversation carrying `say`, `step`, `tool`, `card`, `trace`, `done`. The poller stays for the desktop until it is switched over.

## 5. The client

### 5.1 Parity with LibreChat (the generic chat)

| Area | Features |
|---|---|
| Conversations | list with search (full text over titles and messages), folders / tags / bookmarks, pin, rename, archive, temporary chat (never stored), export (Markdown, JSON, PDF), share by link within the company, **assign to a colleague**, **hand over** with a note |
| Messages | streaming, stop, edit and resend, regenerate, **branches** (a fork per edit, switch between branches), copy, feedback 👍 / 👎 with a reason, cost per answer on hover, the tech trace popup (`aiagent/tech.js`) |
| Models | the admin-curated list (model specs) grouped by provider, Auto (the router), per-conversation model, presets (model + system prompt + tools + temperature), default preset per role |
| Agents | the specialists (Fusion Analyst, WMS Operator, Order Desk, Data Loader, Reporter, Debtors Desk, Customer Desk) plus **user-built agents**: name, instructions, tools from the catalogue the user may use, files, model; private / team / company visibility; a marketplace page; versioning and an owner |
| Prompt library | saved prompts with variables, private / team / company, used with `/` in the composer |
| Files | upload PDF, images, Office, CSV; per-conversation and per-agent files; file search (RAG) over the user's and the team's documents; the Debtors / BIP / Finance PDFs the modules produce can be attached by reference |
| Tools | the governed catalogue; **external MCP servers** registered by admins (company) or by the user (personal, OAuth where the server needs it); OpenAPI actions; web search through the router (Brave / Serper / SearXNG as configured) |
| Artifacts | the rich output already in `format.js`: Markdown, tables, callouts, badges, charts, HTML through the allow-list sanitizer in a sealed frame; add Mermaid and a side panel that keeps the latest artifact open; download as HTML / PNG / CSV / Excel |
| Code | the Code tab (Python, JavaScript, C#, PowerShell, HTML) with data sources; server-side sandbox for web users, local runtimes in the desktop app |
| Voice | push-to-talk dictation and the hands-free voice mode with the hub's STT / TTS providers; language and voice per user |
| Camera | photo attachments from the browser camera; the vision operations |
| Memory | personal memories (the `remember` tool) with a view / edit / delete page; team memories by an admin |
| Interface | EN / FR, light / dark, keyboard shortcuts (Ctrl+K search, Ctrl+Shift+V voice), accessibility (keyboard, screen reader labels), phone layout |
| Account | profile, API tokens for other clients (shown once), connected MCP servers, usage this month against the budget |

### 5.2 What LibreChat does not have (the vertical layer, all required in v1)

| Feature | What the user sees |
|---|---|
| **Approval cards** | A write proposes a card: what, where, how many, the exact payload. Approve / Deny / Edit. The card is registered server-side, used once, expires. A denied policy shows why. |
| **Approval inbox** | Requests from agents and jobs land in an inbox decided by the right role from any device, including the phone page. |
| **Kill switch** | A banner on every page when AI is paused, who paused it and why; admins resume. |
| **Verified outcomes** | Every write shows *sent → re-read → DONE / FAILED* with the evidence line (the line reads Cancelled, the IRN returned, the row count). |
| **Specialists with hand-off** | The supervisor routes; `@wms`, `@orders`, `@debtors`, `@crm` pins; hand-off keeps the conversation. |
| **Company knowledge** | Facts and verified examples surface as chips under an answer ("used 3 facts, 1 example"); a user proposes a fact in one click; approvers see a queue; a correction replaces the fact everywhere. |
| **Knowledge gaps** | Questions that failed or got 👎, grouped by topic, with "teach this" leading to a new fact or example. |
| **Evals as a feature** | Accuracy and cost per correct answer per model and task; nightly golden questions; an alert when a model update changes answers. |
| **Data-class routing** | Each specialist's data class decides which providers may see the prompt; the answer footer names the model actually used. |
| **Jobs** | Scheduled conversations with a lease, running on the server, results in the inbox or a channel; the Shipping Agent, watchdogs and autopilots already follow this pattern. |
| **Deep links** | A result opens in Fusion SQL, the trip in Trip Management, the customer in CRM; from the web client the link opens the desktop app when it is installed (`graysrms://` protocol handler) or the module's web page. |
| **Shared conversations** | Assign, hand over, escalate; a team queue of conversations that *need you*. |
| **Observability** | Who used what, failures, tool errors, latency, cost by department, model drift, in the admin console and exportable. |

### 5.3 The admin console

Users and identities (SSO mapping to app logins), roles, module access (the existing User Access tab moves here), tool policies per role and tool (ASK / AUTO / DENY, thresholds such as max rows or max orders), provider keys (write-only, test button), model specs and presets, data classes per task, budgets per department with alerts, MCP server registry (company servers, allowed personal servers, the OAuth apps), knowledge approvals and gaps, evals, audit search and export, the kill switch, retention and redaction settings, announcements.

## 6. Gateway faces

### 6.1 MCP server (our tools for any client)

`/mcp` over streamable HTTP. A Bearer token acts as an app login (as `FusionModel.Access.TokenStore` does today). The server lists the tools the login's role may see, enforces the policy per call, raises approval cards through the inbox (and MCP elicitation where the client supports it), writes the audit row, applies the kill switch. The desktop-only tier is not offered.

This is what a Claude Desktop user adds: **one server**. LibreChat and Open WebUI register it once for everyone.

### 6.2 OpenAI-compatible endpoint (our router for any client)

`POST /v1/chat/completions` and `/v1/models`, streaming supported. LibreChat's "custom endpoint" and Open WebUI's "OpenAI connection" point here. The router applies data classes, budgets, the kill switch and the audit; keys stay on the server. Tool calls in the OpenAI format are translated to the providers that need Anthropic-shaped blocks (the hub already does both shapes).

### 6.3 Desktop app relay

The WMS host keeps its relay but points at the shared Gateway (`hub.url` in the host settings, TLS), with a per-user token obtained once at login. Everything on the AI Agent page works as today, and the conversation list is the same one the web client shows.

## 7. Data model

Oracle ADB, the APEX database. Existing tables are kept; new ones use the prefix `WMS_AIW_`.

**Kept as they are:** `WMS_AI_CONTROL` (kill switch, settings), `WMS_AI_AUDIT`, `WMS_AI_INBOX`, `WMS_AI_CONVERSATIONS` (becomes the conversation header), `WMS_AI_CODE_SNIPPETS`, `WMS_AIHUB_EVALS`, `WMS_APP_MODULES`, `WMS_USER_MODULE_ACCESS`, `WMS_USER_ACCESS_LOG`, `WMS_FUSION_KNOWLEDGE` (+ `scope`).

**New**

| Table | Purpose |
|---|---|
| `WMS_AIW_USERS` | app login, display name, e-mail, status, default role, language, time zone, created / last seen |
| `WMS_AIW_IDENTITIES` | SSO subject ↔ app login (issuer, subject, e-mail), API tokens (SHA-256 only, name, scopes, expiry, last used) |
| `WMS_AIW_ROLES`, `WMS_AIW_USER_ROLES` | roles (admin, approver, operator, analyst, viewer, custom) and membership |
| `WMS_AIW_POLICIES` | role × policy key → ASK / AUTO / DENY + thresholds JSON (the resolution order: user, role, default; PROD rule for db_write) |
| `WMS_AIW_THREADS` | thread id, owner, module, specialist, model, preset, title, status, assigned_to, shared_with, branch root, temporary flag, tags |
| `WMS_AIW_MESSAGES` | thread, parent message (branches), role, content JSON (blocks), model, tokens in / out, cost, latency, created |
| `WMS_AIW_EVENTS` | the live timeline (say, step, tool, card, trace) per message, for replay |
| `WMS_AIW_AGENTS`, `WMS_AIW_AGENT_VERSIONS` | user-built agents: owner, visibility, instructions, tools, files, model; versions |
| `WMS_AIW_PROMPTS` | prompt library with variables and visibility |
| `WMS_AIW_FILES`, `WMS_AIW_CHUNKS` | uploaded files (BLOB or object storage reference, SHA-256, owner, visibility, retention), text chunks with embeddings (Oracle AI Vector Search) |
| `WMS_AIW_TOOLS` | the catalogue as deployed: name, tier, risk, policy key, specialist, schema hash, enabled |
| `WMS_AIW_MCP_SERVERS`, `WMS_AIW_MCP_GRANTS` | registered external MCP servers (URL / command, auth type, company or personal), per-user OAuth grants (encrypted refresh tokens) |
| `WMS_AIW_APPROVALS` | approval cards: fingerprint, tool, input hash, pod, issued to, expires, decided by / at, outcome (the host's in-memory registry made durable and shared) |
| `WMS_AIW_BUDGETS`, `WMS_AIW_USAGE` | budgets per department / user / task and the usage ledger (model, tokens, cost, provider, data class) |
| `WMS_AIW_MEMORIES` | personal and team memories |
| `WMS_AIW_JOBS`, `WMS_AIW_JOB_RUNS` | scheduled conversations with lease, next run, last result |
| `WMS_AIW_KNOWLEDGE_GAPS` | failed / disliked questions grouped by topic with a *taught* link |
| `WMS_AIW_SETTINGS` | model specs, presets, data classes, providers (keys are never here), retention, redaction rules, announcements |

Retention: messages and files per policy (default 24 months, temporary chats never stored), audit never deleted, usage aggregated monthly after 13 months.

## 8. APIs

Base `https://<gateway>/`. Auth: session cookie (web client after SSO) or `Authorization: Bearer <token>`.

| Group | Endpoints |
|---|---|
| Auth | `GET /auth/login` (OIDC redirect), `GET /auth/callback`, `POST /auth/logout`, `GET /me`, `POST /me/tokens`, `DELETE /me/tokens/{id}` |
| Threads | `GET/POST /v1/threads`, `GET/PATCH/DELETE /v1/threads/{id}`, `POST /v1/threads/{id}/messages` (send), `POST /v1/threads/{id}/resume` (tool results, card decisions), `POST /v1/threads/{id}/branch`, `POST /v1/threads/{id}/assign`, `GET /v1/threads/{id}/stream` (SSE), `GET /v1/threads/{id}/events`, `POST /v1/threads/{id}/feedback`, `GET /v1/search?q=` |
| Agents, prompts, presets | `GET/POST /v1/agents`, `/v1/agents/{id}/versions`, `GET/POST /v1/prompts`, `GET /v1/models`, `GET/POST /v1/presets` |
| Files | `POST /v1/files` (multipart), `GET /v1/files/{id}`, `POST /v1/files/{id}/index`, `GET /v1/files/search?q=` |
| Tools and MCP | `GET /v1/tools` (what this login may use), `GET/POST /admin/mcp/servers`, `POST /v1/mcp/servers/{id}/connect` (user OAuth), `GET /v1/mcp/servers/{id}/tools` |
| Approvals | `GET /v1/approvals` (mine to decide), `POST /v1/approvals/{id}/decide`, `GET /v1/inbox` |
| Knowledge | `GET /v1/knowledge/search`, `POST /v1/knowledge/propose`, `POST /v1/knowledge/{id}/approve|reject`, `GET /v1/knowledge/gaps` |
| Jobs | `GET/POST /v1/jobs`, `POST /v1/jobs/{id}/run`, `GET /v1/jobs/{id}/runs` |
| Voice | `POST /voice/stt`, `POST /voice/tts`, `GET /voice/settings` (existing) |
| Faces | `POST /v1/chat/completions`, `GET /v1/models` (OpenAI-compatible); `/mcp` (streamable HTTP) |
| Control | `GET /control/status`, `POST /control/pause|resume`, `GET /admin/audit?…`, `GET /admin/usage?…`, `GET /admin/evals`, `POST /admin/evals/run`, `GET/PUT /admin/policies`, `GET/PUT /admin/settings`, `GET/PUT /admin/users|roles` |
| Health | `GET /health`, `GET /version`, `GET /metrics` (OpenTelemetry / Prometheus) |

The existing `/agent/*` routes stay for the desktop app until it moves to `/v1/threads`.

## 9. Security and governance

- **Identity.** OIDC (Microsoft Entra ID first, any OIDC later), SAML optional, local accounts only for break-glass. Every identity maps to an app login, the one the WMS policies and audit already use. Service tokens act as a named app login and carry scopes.
- **Secrets.** Provider keys, Fusion credentials, MCP OAuth tokens and the signing key live in the server's secret store: Windows Credential Manager under the service account (as the pipeline server does), OCI Vault or HashiCorp Vault when available. Never in Oracle, never in a config file, never returned by an API. Rotation without restart (the hub already re-reads its token file).
- **Policies.** Resolution order user → role → default; `db_write` always on the PROD rule; AUTO limited by thresholds (rows, orders, body lines); DENY explained to the user. The same keys the desktop app uses, so one policy table serves both.
- **Approval cards.** Issued by the server with a fingerprint (tool + exact input + pod + login), single use, 12 h expiry, decided in the client, in the inbox or on the phone; a card is never honoured after the policy turned to DENY or the kill switch was pulled.
- **Kill switch.** Checked before every model call that can lead to an action, before every tool run and before every job tick. Anyone may pause, admins resume, every change audited.
- **Verified writes.** An executor that changes data must re-read and report; the catalogue marks such tools `verify: true` and the client renders the evidence line.
- **Prompt injection.** Tool output is data: wrapped, length-capped, HTML stripped, URLs and e-mail addresses flagged; external MCP servers are allow-listed and their tool descriptions reviewed on registration and on change (schema hash). The same `DllInspector.Redact` masking before anything leaves for a model.
- **Data classes.** public / internal / fusion-data / personal per task and per specialist; a provider must be allowed for the class; the answer names the model used.
- **PII and redaction.** Optional redaction rules (patterns per field) applied before the model call; the original stays in Oracle for the user.
- **Audit.** Every turn, tool call, approval, policy change, key change, sign-in; exportable; never deleted.
- **Transport.** TLS everywhere; the desktop relay pins the Gateway certificate; SSE through the reverse proxy with buffering off.
- **Code sandbox.** Server-side code runs in a container or job object with no network by default, CPU / memory / time limits, the user's result files only.
- **Residency.** One deployment per company, in the company's region; providers chosen per data class so Fusion data can stay with a provider in-region or on a local model.

## 10. Knowledge and retrieval

Three layers, all searchable from one place:

1. **Facts and verified examples** (the existing `WMS_FUSION_KNOWLEDGE` model, generalised): kind, scope (module), status PROPOSED / APPROVED / REJECTED, confidence, use counts; selection by word overlap and hints as `kbForAsk` does today, moved server-side.
2. **Documents**: uploaded files chunked and embedded (Oracle AI Vector Search in ADB; Voyage or a provider embedding; BM25 + trigram fallback as in `Catalog.cs`), permission-aware (owner, team, company), cited in answers with the page or section.
3. **Live systems**: the tool catalogue (Fusion SQL, APEX, Fusion Model, modules); the semantic layer of the Fusion Model gives one definition per measure so every chat returns the same numbers.

Loops that make it a *company* brain: 👍 on a verified answer proposes a fact and an example; 👎 or a failed tool call lands in knowledge gaps; approvers see one queue; a replaced fact deprecates the old one for everyone; evals re-run the verified examples nightly.

## 11. Deployment

- **Server**: Windows Server 2019+ (NSSM service like the pipeline server) or Linux (systemd / Docker). Python 3.11+, the Gateway, the vision and code workers; the .NET Fusion Client Server beside it when Fusion Model, MRA or BIP are needed.
- **Reverse proxy**: IIS (ARR) or nginx with TLS, SSE pass-through, WebSocket for voice if used.
- **Database**: the APEX Autonomous Database (python-oracledb, wallet in the secret store). No new database product.
- **Object storage** (optional): OCI Object Storage for files above a size threshold; otherwise BLOBs.
- **HA**: two Gateway instances behind the proxy; leases in Oracle (the `WMS_W2_LEASE` pattern) keep jobs single-runner.
- **Install**: one installer that asks for the Oracle wallet, the OIDC app, the first admin and the provider keys, runs the migrations, starts the service and prints the URLs for the web client, the MCP face and the OpenAI face.
- **Upgrade**: versioned migrations (the hub's `schema_version`), blue / green by stopping one instance.

## 12. Delivery phases

| Phase | Scope | Rough size |
|---|---|---|
| 0 · Decide and lay the foundation | The build-vs-integrate decision for the client (chapter 13). Shared Gateway: Oracle store behind the hub's store interface, OIDC sign-in, app-login mapping, per-user tokens, SSE, TLS, installer as a Windows service. | 3–4 weeks |
| 1 · Faces first | MCP server face and OpenAI-compatible face with policies, cards through the inbox, kill switch, audit. Register two or three external MCP servers. **This alone captures existing Claude Desktop / LibreChat users.** | 2–3 weeks |
| 2 · Admin console | Users, roles, module access (moved), tool policies, provider keys, model specs, budgets, audit search, kill switch, MCP registry. | 3 weeks |
| 3 · Web client core | Conversations with branches and search, specialists and user agents, files, tools and cards, artifacts, voice, memory, EN / FR. Transport adapter so the desktop AI Agent page and the web client share one code base. | 6–8 weeks |
| 4 · Knowledge and evals | Knowledge generalised to every module, document RAG with Oracle vectors, gaps, approvals queue, nightly golden questions with drift alerts. | 3–4 weeks |
| 5 · Jobs, phone, vision on the server | Job runner with leases, phone poller, vision and code workers, approval from the phone page. | 3 weeks |
| 6 · Polish | Presets, prompt library, sharing and hand-over, export, announcements, accessibility pass, load test to 200 concurrent users. | 3 weeks |

Phases 0–2 are the same whichever client is chosen. Phase 3 is the part LibreChat would replace.

## 13. Build or integrate the client

| | Build our Workbench client | Integrate LibreChat (or Open WebUI) |
|---|---|---|
| Time to a usable company client | after phase 3 (≈ 4 months) | after phase 1 (≈ 6 weeks) |
| Cards, grids, approvals in the chat | native | text or artifacts; approvals through the inbox / MCP elicitation (verify support) |
| Chat polish, branching, RAG, agent builder | ours to build and maintain | included, maintained by a large community |
| Hosting | our service on Windows or Linux | Node + MongoDB + Meilisearch + RAG service, usually Docker; someone owns that server |
| Licence / ownership | ours | MIT; LibreChat owned by ClickHouse since Nov 2025 |
| Branding | ours | theme and logo; deep changes mean a fork |
| Governance | in the Gateway either way | in the Gateway either way |

**Recommendation.** Do phases 0–2 now; they are the product. Pilot LibreChat on top at one client to learn what people ask for. Build phase 3 only if the pilot shows that in-chat cards, grids and hand-offs matter to the operational roles more than LibreChat's polish matters to everyone else. The transport adapter in phase 3 is small either way, because the desktop AI Agent page must move to the shared Gateway regardless.

## 14. Risks

- **Scope.** A LibreChat-class client is months of UI work that earns nothing on its own. Mitigation: phases 0–2 first, pilot before phase 3.
- **Hosting at customers.** A shared server, TLS, SSO and a wallet are new operational duties for customers used to a desktop installer. Mitigation: one installer, a health page, the pipeline-server service pattern already proven.
- **MCP security.** Every registered server widens the injection surface. Mitigation: allow-lists, description review, schema hashes, output wrapping, and the policy layer in front of every write.
- **Model and vendor drift.** Provider APIs and prices change. Mitigation: the router, the price table, nightly evals.
- **Desktop-only tools in a web client.** Expectations. Mitigation: show them as *desktop only* with a one-click open of the desktop app.
- **Cost control.** Easy access means more calls. Mitigation: budgets, the cheap task route, local models for voice and classification.

## 15. Open decisions

1. Build or integrate the client after phase 2 (chapter 13).
2. Identity provider at the first customer: Entra ID assumed; confirm.
3. Where the server lives: customer's Windows Server, OCI compute next to the ADB, or our hosting.
4. Which external MCP servers to register first at the pilot client.
5. Vector store: Oracle AI Vector Search (needs 23ai) or DuckDB VSS inside the service.
6. Name. *Fusion Client Workbench* and *Fusion Client Gateway* are working names.

## 16. Success measures

- Every model call at the pilot client attributed to a person and a department within the first week.
- Zero provider keys or Fusion credentials on user laptops after cut-over.
- Approved facts used in ≥ 50 % of Fusion SQL answers after one month; knowledge gaps falling week on week.
- Eval accuracy per task tracked per model; no unnoticed regression after a model update.
- Operational writes (cancellations, MRA, pick release) only through verified tools with cards, none through raw MCP servers.
- Users of the pilot client prefer the company sign-in over personal Claude Desktop keys, measured by active users and by the count of personal MCP servers still in use.

---

*Related documents:* `docs/AI_AGENT.md` (the agent today), `ai-hub/README.md` (the hub today), `Fusion-Client-AI-strategy-notes-2026-10-23.pdf` (the session notes this design comes from), CLAUDE.md items 13, 16, 19, 21 and 41.
