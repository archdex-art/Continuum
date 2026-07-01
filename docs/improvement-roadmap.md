# Continuum — Improvement Roadmap

# Executive Summary

Continuum is a two-tier AI engineering-intelligence platform: a Next.js console (auth, repository management, dashboards, an in-browser workspace) backed by a Python/FastAPI engine that clones, indexes, and runs a multi-agent analysis pipeline (bug, security, architecture, review, dependency, docs) over a codebase via Qdrant + Gemini. A companion terminal CLI now gives the same engine a keyboard-driven, Claude-Code-style interface.

The product idea is strong and timely: "GitHub Copilot for engineering leadership" — continuous, multi-agent code intelligence with a scored, prioritized action plan, not just chat. The backend orchestration (shared retrieval, token budgeting, static pre-analysis, quality gate, caching) is genuinely well designed and is the project's core asset.

The gap between vision and reality is concentrated in three places: (1) the in-browser workspace (AI chat, terminal-adjacent panels) is largely mocked rather than wired to the real engine; (2) the product has one primary surface (repository health dashboard) and needs 2–3 more differentiating workflows to stand out; (3) there is no persistent memory, no real-time push (everything is polling), and no plugin/extension surface — all of which are now table stakes for developer tools in this category.

This report catalogs concrete, realistic improvements and a set of genuinely differentiating features, then sequences them into a roadmap.

**Budget constraint applied throughout this revision: $0.** Every recommendation below is deliverable using self-hosted, free-tier, or already-owned infrastructure (Docker-hosted Postgres/Redis/Qdrant, the free tier of Gemini, GitHub's free OAuth Apps and GitHub Apps, open-source libraries). Recommendations that would normally imply paid SaaS (hosted observability, managed vector DBs, paid CI minutes, app-store distribution) have been reframed with a free/self-hosted equivalent or explicitly deferred with the cost called out. Any recommendation with a real, unavoidable variable cost (primarily: Gemini API calls beyond the free tier at scale) is flagged and given a cost-control mechanism (caching, manual triggers, hard caps) rather than removed outright, since the LLM calls are core to the product.

---

# Current Project Assessment

## What Continuum Is
- **Client** (`client/`): Next.js 16 + React 19 app. NextAuth (GitHub OAuth + credentials), Prisma/Postgres, BullMQ + Redis workers, a console UI (dashboard, repositories, bugs, security, architecture, code review, PRs, analytics, monitoring, settings), and an in-browser "workspace" (file explorer, Monaco editor, xterm.js terminal, AI chat panel).
- **Engine** (`engine/`): FastAPI service. Clones repos, chunks + embeds code, indexes into Qdrant, runs a registry of specialized agents through a shared orchestrator with intent classification, token budgeting, static pre-analysis (secret scanning), a confidence-based quality gate, and Redis-backed result caching. Aggregates findings into per-domain scores and a prioritized action plan (`ActionEngine`).
- **Terminal** (`terminal/`): standalone Node/TS CLI — persistent session, slash commands, command palette, streaming renderer, status line — talking to the engine over the same authenticated HTTP boundary as the web client.

## Target Users
Engineering leads and senior ICs who need a continuous, automated read on codebase health across many repositories — bug/security/architecture risk, dependency health, and a triaged action plan — without manually running five different linters/scanners and stitching results together.

## Current Workflow
1. Sign in (GitHub OAuth or credentials) → connect a workspace.
2. Import a repository (server now re-validates against GitHub — see security work already done this session).
3. Engine clones, chunks, embeds, indexes; runs the agent orchestra in the background.
4. Dashboard shows scores, risk level, findings, and an action plan.
5. Optionally open the in-browser workspace (file tree, editor, terminal, AI chat) or the new terminal CLI to ask questions and re-run agents.

## Architecture Map
```mermaid
flowchart LR
  subgraph Client [Next.js Client :3000]
    UI[Console UI] --> API[API Routes]
    API --> Prisma[(Postgres via Prisma)]
    API --> EngineClient[engineClient.ts]
    Worker[BullMQ Worker] --> Redis[(Redis)]
  end
  subgraph Engine [FastAPI Engine :8000]
    Routers[/repositories /chat /agents /sandbox/] --> Orchestrator
    Orchestrator --> Agents[Bug/Security/Arch/Review/Dep/Docs Agents]
    Orchestrator --> Retrieval[Shared Retrieval] --> Qdrant[(Qdrant)]
    Orchestrator --> Gemini[Gemini LLM]
    Orchestrator --> Cache[(Redis Cache)]
  end
  subgraph Terminal [CLI]
    REPL --> EngineClient2[engineClient.ts]
  end
  EngineClient -->|Bearer token| Routers
  EngineClient2 -->|Bearer token| Routers
```

---

# Strengths

1. **The orchestrator is the real product.** Intent classification → minimal agent selection → shared retrieval (embed once, reuse context across agents) → per-agent token caps → confidence-gated findings → cached results is a mature design most "AI code review" tools skip. It directly controls LLM cost and noise.
2. **Scoring and action-plan aggregation give the UI a stable contract.** `ActionEngine`'s exponential-decay scoring and severity weighting turn raw findings into something a non-technical stakeholder can read at a glance.
3. **Clean two-tier separation.** The engine has zero UI concerns; the client has zero LLM/embedding concerns. This makes independent scaling and independent teams plausible.
4. **A real terminal-first interface now exists**, isolated in `terminal/`, DI-based, tested, with no coupling to client/engine internals — a genuine differentiator versus most "AI dashboard" competitors that are web-only.
5. **Security posture was hardened this session**: fail-fast encryption key, engine-wide bearer auth, centralized `engineClient.ts`, GitHub-verified imports, restricted CORS — the foundation is now sound enough to build on without re-litigating trust boundaries.

# Weaknesses

1. **The in-browser workspace is a facade.** `AIChatPanel.tsx` ships hardcoded fake model names (`claude-opus-4-8`, etc.) and no visible wiring to the engine's `/chat` or `/agents` endpoints — it's the single most visible "this doesn't actually work" surface a new user will hit after import completes.
2. **Everything is polling.** Status pages, dashboards, and the workspace all re-fetch on a timer (`router.refresh()` every 5s per the original audit) instead of push (SSE/WebSocket) — wasteful and makes the product feel laggy compared to competitors with live status.
3. **No persistent memory or cross-session context.** Every chat, every terminal session, every workspace visit starts cold. Competitors (Cursor, Copilot Workspace) increasingly differentiate on "remembers what we discussed."
4. **Single point of workflow: the dashboard.** There's no code-review-on-PR flow, no CI/CD gate, no Slack/Linear integration — the product currently only works if a human remembers to open the app.
5. **No plugin/extension model.** The agent registry is extensible in Python, but there's no way for a user or third party to add a custom agent, a custom rule, or a custom data source without forking the engine.
6. **WebSocket terminal bypasses the auth boundary** (documented limitation — browser WebSockets can't set custom headers) — acceptable short-term, but a real gap versus the HTTP surface's now-solid auth.
7. **No offline/degraded mode messaging in the UI** for when the engine, Qdrant, or Gemini key is missing — users see generic errors rather than actionable guidance (the terminal now does this well; the web UI does not).
8. **Testing is unit-level only.** 51 tests cover auth/import/status/sandbox logic in isolation; there is no integration or E2E coverage proving the full import→scan→score pipeline works end-to-end.

---

# Practical Improvements

## Critical

### 1. Wire the workspace AI chat to the real engine
- **Description:** Replace `AIChatPanel.tsx`'s mocked model list and local-only message state with real calls to `/api/chat` (the authenticated proxy already built) and `/api/repositories/[id]/analysis`.
- **Current limitation:** Users open the workspace expecting a working assistant and get a non-functional demo.
- **Proposed solution:** Reuse the `ChatClient.tsx` → `/api/chat` pattern; add a repo-scoped system prompt; stream via SSE (see Architectural Enhancements).
- **Expected impact:** Converts the highest-visibility "broken" surface into the product's core loop.
- **Difficulty:** Medium. **Priority:** Critical.

### 2. Replace polling with push updates (SSE)
- **Description:** Add an SSE endpoint (`/api/repositories/[id]/events` or engine-side `/ws/status`) that pushes scan/agent status transitions instead of the client polling every few seconds.
- **Current limitation:** Wasted requests, stale-feeling UI, and it doesn't scale past a handful of concurrently-watched repos.
- **Proposed solution:** FastAPI `EventSourceResponse` on the engine, or a lightweight Redis pub/sub → Next.js Route Handler SSE bridge.
- **Expected impact:** Real-time feel; materially fewer requests at scale.
- **Difficulty:** Medium. **Priority:** Critical.

### 3. Make status transitions idempotent and job-aware
- **Description:** Introduce a single status-transition service keyed by `importJobId` so concurrent scan/reanalyze/webhook events cannot leave a repo stuck in `pending`/`running`.
- **Current limitation:** Status is currently updated ad hoc from multiple call sites (route handlers + background worker + engine callbacks).
- **Proposed solution:** One `ImportStatusService.transition(jobId, from, to)` with guarded state machine transitions.
- **Expected impact:** Eliminates the class of "stuck at 40%" bug reports.
- **Difficulty:** Medium. **Priority:** High.

## High Priority

### 4. Zod (or equivalent) schema validation on all API routes
- **Description:** Every route currently hand-rolls `typeof x === 'string'` checks (as I added to `/api/chat` and `/api/repositories/import`). Consolidate into shared Zod schemas.
- **Proposed solution:** `lib/schemas/*.ts` with one schema per route payload, parsed at the top of each handler.
- **Expected impact:** Removes duplicated validation code, gets free TypeScript inference, and closes any payloads I didn't get to.
- **Difficulty:** Low–Medium. **Priority:** High.

### 5. Integration test suite for the full pipeline
- **Description:** A test that actually imports a small fixture repo, waits for scan completion, and asserts the aggregated score/action-plan shape — exercising Next.js API + engine + Qdrant + Postgres together. Run locally via docker-compose and in **GitHub Actions' free tier** (2,000 free minutes/month on public repos, and free for private repos on personal accounts up to the same limit) — no paid CI required.
- **Expected impact:** Catches the exact class of bug found live this session (config crash, Qdrant TLS mismatch, missing module) before a user hits it.
- **Difficulty:** Medium–High. **Priority:** High. **Cost:** $0 (self-hosted services + free CI minutes).

### 6. Retry/backoff around GitHub, Qdrant, Redis, and Gemini calls
- **Description:** Wrap `engineFetch`, `GithubService`, and the Gemini client with a small retry policy (e.g. exponential backoff, 2–3 attempts) for transient network failures.
- **Expected impact:** Reduces false-failure imports and flaky chat responses.
- **Difficulty:** Low. **Priority:** High.

### 7. WebSocket authentication for the sandbox terminal
- **Description:** Issue a short-lived, single-use ticket from the authenticated `/api/sandbox/[id]` route, passed as a query param on the WS upgrade and validated engine-side before accepting the connection.
- **Expected impact:** Closes the one remaining auth gap on the HTTP-hardened engine.
- **Difficulty:** Medium. **Priority:** High.

## Medium Priority

### 8. Consolidate repository view-model shaping
- **Description:** Multiple pages (dashboard, repositories, analysis) each re-derive the same repo/import/score shape from Prisma results.
- **Proposed solution:** A single `toRepositoryViewModel()` server-side selector.
- **Difficulty:** Low. **Priority:** Medium.

### 9. Split oversized client components
- **Description:** `ConsoleDashboard.tsx` (26KB), `AgentsClient.tsx` (27KB), `ArchitectureClient.tsx` (28KB) mix data-fetching, shaping, and rendering in one file.
- **Proposed solution:** Extract presentational sub-components + a data hook per page.
- **Difficulty:** Medium. **Priority:** Medium.

### 10. Structured logging + request correlation IDs
- **Description:** Both tiers currently log with `console.*`/`logging` ad hoc. Add a correlation ID generated at the Next.js edge, forwarded through `engineFetch` as a header, and logged on both sides as structured JSON to stdout — readable via `docker compose logs` / `journalctl`, no paid log-aggregation SaaS (e.g. Datadog, Sentry) required.
- **Expected impact:** Makes a single user-reported bug traceable across both services.
- **Difficulty:** Medium. **Priority:** Medium. **Cost:** $0 (stdout + existing `logging`/`console`, optionally piped to self-hosted Grafana Loki later — not required now).

## Low Priority / Nice to Have

### 11. `.env.example` files + one-command dev bootstrap script
- **Description:** Codify what was manually reconstructed this session (docker-compose up, prisma migrate, venv, three background processes) into a single `./scripts/dev.sh`.
- **Difficulty:** Low. **Priority:** Low (but very high leverage for onboarding — see Quick Wins).

### 12. Accessibility audit of console + landing page
- **Difficulty:** Medium. **Priority:** Low.

### 13. Landing page performance (defer WebGL/GSAP hydration)
- **Difficulty:** Medium. **Priority:** Low.

---

# Innovative Features

### 1. Continuum Memory — durable, per-repo project memory
- **Problem it solves:** Every chat/terminal session starts from zero context about prior findings, decisions, or "we already discussed this and decided to ignore it."
- **User value:** Ask "what did we decide about the auth refactor last week?" and get a real answer.
- **How it works:** A `memory` table (repo-scoped, append-only facts + decisions extracted from chat/agent runs via a lightweight summarization pass), retrieved alongside code chunks in `shared_retrieval.py` for every chat/agent call.
- **Technical architecture:** New `services/memory_service.py` writing to Postgres (via the engine's existing `database_service`), embedded into Qdrant under a separate `memory` collection so it's retrievable by the same vector search path already built.
- **Complexity:** Medium. **Effort:** 2–3 weeks.
- **Differentiator:** Turns Continuum from a stateless scanner into a genuine long-lived engineering assistant — the single biggest gap versus Cursor/Copilot-style "remembers nothing" tools.

### 2. Action Plan → PR: one-click remediation drafts
- **Problem it solves:** The action plan tells you *what's* wrong but stops short of fixing it.
- **User value:** Click a finding → engine drafts a patch (using the existing sandbox + Gemini) → opens a real GitHub PR for review.
- **How it works:** New `/agents/remediate` endpoint takes a finding ID, retrieves the relevant chunk + surrounding file via `ingestion_service`, asks Gemini for a minimal diff, applies it in the sandbox container, and calls the GitHub API (via the user's already-connected `GithubAccount` token) to open a PR.
- **Technical architecture:** Reuses `sandbox_manager` (already implemented this session) for a safe execution environment; reuses `GithubService`/Octokit already in the client.
- **Complexity:** High. **Effort:** 4–6 weeks.
- **Differentiator:** Closes the loop from "detected" to "fixed" — the natural evolution of the existing scoring/action-plan feature, and the thing that turns a dashboard into a workflow tool.

### 3. Multi-Agent Debate Mode
- **Problem it solves:** Single-agent findings can be wrong or low-confidence; users have no way to interrogate *why* an agent flagged something.
- **User value:** For any finding, click "Challenge" — the security agent and the architecture agent debate the tradeoff (e.g. "is this actually exploitable given the auth middleware?") and the orchestrator's quality gate re-scores confidence based on the exchange.
- **How it works:** A structured two-turn exchange between two agent prompts, orchestrated by `orchestrator.py`, feeding into `finding_processor.py`'s existing confidence threshold.
- **Complexity:** Medium. **Effort:** 2 weeks.
- **Differentiator:** No competitor exposes agent *disagreement* as a first-class UX signal — it builds trust by showing the system's own uncertainty rather than hiding it.

### 4. Continuum Terminal MCP Server
- **Problem it solves:** The terminal (and engine) currently only talk to each other; they're invisible to other AI coding tools (Claude Code, Cursor) a user already has open.
- **User value:** Run `continuum mcp serve` and expose repo health, chat, and agent-run tools as MCP tools any MCP-compatible client can call — so a developer in Claude Code can ask "what does Continuum's security agent think of this file?" without leaving their existing tool.
- **How it works:** A thin MCP server in `terminal/src/mcp/` wrapping the existing `EngineClient` methods as MCP tool definitions (stdio transport, matching the terminal's DI architecture).
- **Complexity:** Medium. **Effort:** 1–2 weeks.
- **Differentiator:** Turns Continuum from a destination app into ambient infrastructure other AI tools can call — the single highest-leverage integration given the current MCP ecosystem momentum.

### 5. Live Repository Health Diff on every push (GitHub App)
- **Problem it solves:** Continuum today is pull-based (user must open the app); competitors like CodeRabbit/Copilot PR review are push-based (comment appears on the PR automatically).
- **User value:** Every PR gets an automatic comment: score delta, new findings, and a link to the full action plan — no context switch required.
- **How it works:** A GitHub App (separate from the existing OAuth flow) subscribing to `pull_request` webhooks, triggering a scoped `reindex` + `agents/run` on the diff only (using the existing chunk-limit/token-budget infra to keep it cheap), posting results as a PR comment via Octokit.
- **Complexity:** High. **Effort:** 4–6 weeks.
- **Differentiator:** Moves Continuum into the CI/CD critical path — the highest-retention integration point for any code-quality product.

---

# Architectural Enhancements

- **Introduce an event bus (Redis Streams or a lightweight pub/sub) between the engine and the client** so status changes, new findings, and remediation results push instead of poll — this underlies both the SSE improvement above and Multi-Agent Debate Mode's live updates.
- **Formalize the agent plugin interface.** `orchestrator.py` already supports `register_agent()`; expose this as a documented, versioned interface (`BaseAgent` contract + a `agents/custom/` discovery path) so users can add domain-specific agents (e.g. a company's internal style guide) without forking the engine.
- **Split `database_service` responsibilities** — it currently seems to serve both Prisma-adjacent repo metadata and clone-info lookups; a clear read model boundary here will make the memory system and event bus easier to build correctly.
- **Formal DTO layer** shared between engine (Pydantic) and client (TypeScript) — generate TS types from the Pydantic models (e.g. via `pydantic-to-typescript` or an OpenAPI-generated client) so the two tiers can't silently drift, which is exactly the class of bug (`ScanRequest` missing `workspaceId`) found in this session's live testing.

# UX Improvements

- **First-run empty states that explain what's happening.** When Gemini/Qdrant/Docker aren't configured, show an actionable banner ("Chat needs a Gemini key — add one in Settings") instead of a generic error, mirroring what the terminal already does well.
- **Inline diff view for findings** (not just text description) — show the exact lines flagged, syntax-highlighted, directly in the action-plan list.
- **Command palette in the web console**, not just the terminal — `Cmd+K` to jump to any repo, run any agent, or open any page, matching the keyboard-first ethos the terminal already established.
- **Sandbox/workspace onboarding.** The workspace's file tree/terminal/chat currently appear all-at-once with no guidance; a short guided first-open ("Ask a question about this repo →") would reduce the "nothing works" first impression.

# Performance Optimizations

- **SSE/WebSocket status push** (see Critical #2) — the single highest-value performance change; removes N polling requests per active session.
- **Lazy-load the landing page's WebGL/GSAP scene** behind an intersection observer or `requestIdleCallback` so first paint isn't blocked by the cinematic experience.
- **Batch embedding requests** in `chunking_service`/`embedding_service` if not already batched — confirm `sentence-transformers` calls use batched `encode()` rather than per-chunk calls.
- **Cache Gemini client and Qdrant client connections** (already true post-fix — both are now lazy singletons) — extend the same lazy-singleton pattern to any other eagerly-constructed service found during a future audit.

# Security Enhancements

- WebSocket ticket-based auth for the terminal (see High Priority #7).
- **Cost-cap on Gemini usage (the one real recurring-cost risk in this project):** rate limit `/chat` and `/agents/*` per user (e.g. in-memory token bucket in the engine, no paid rate-limiting service needed), enforce Gemini's free-tier daily request cap via a simple counter in Redis (already self-hosted), and keep the existing per-agent `max_tokens`/chunk-limit budgets in `core/config.py` as hard ceilings. This is the single most important item for a genuinely $0 deployment, since it is the only component with a metered, non-self-hostable upstream cost.
- Rate limiting on `/api/waitlist` and `/api/auth/signup` (prevents abuse, not a cost driver itself but cheap to add alongside the above).
- Dependency vulnerability scanning in CI using **`npm audit` and `pip-audit`** — both free, open-source, and already runnable in the free GitHub Actions tier; no paid Snyk/Dependabot-Pro subscription needed.
- Secrets scanning pre-commit hook (the engine already has a `static_analyzer` secret-scanning pass for *scanned repos* — apply the same idea to Continuum's own repo via a pre-commit hook, using a free tool like `gitleaks`).

---

# AI & Automation Opportunities

- **Continuum Memory** (Innovative Feature #1) — the foundational AI capability everything else compounds on.
- **Action Plan → PR** (Innovative Feature #2) — automation that closes the loop from detection to fix.
- **Scheduled re-scans** — cron-triggered `reanalyze` for repos with active development (detect via GitHub webhook `push` events) so scores stay fresh without manual re-import.
- **Natural-language repo queries beyond chat** — e.g. "show me every repo with a security score below 60" as a first-class dashboard filter, powered by the same scoring data already computed.

# Competitive Analysis

| Product | Strength | Continuum's Angle |
|---|---|---|
| GitHub Copilot / Copilot Workspace | Inline code completion, PR summaries | Continuum goes deeper: multi-agent, scored, cross-repo health — not just per-PR suggestions |
| CodeRabbit / Coderabbit-style PR bots | Automatic PR review comments | Continuum's orchestrator (shared retrieval, token budgeting, confidence gating) is more cost-aware and auditable; PR-triggered review is a gap to close (Feature #5) |
| Cursor / Windsurf | IDE-native, fast inline edits | Continuum is not an IDE and shouldn't try to be one — its differentiation is *fleet-level* visibility across many repos, not single-file editing |
| Claude Code / Gemini CLI | Terminal-native, keyboard-driven, MCP-aware | Continuum's new terminal directly answers this category; MCP server (Feature #4) is the natural next step to interoperate rather than compete |
| Linear | Opinionated, fast, keyboard-first PM workflow | Inspiration for the command palette and status-line UX improvements above |

# Product Differentiators

1. **Fleet-level engineering health, not single-repo/single-PR review.**
2. **Auditable, cost-aware multi-agent orchestration** (shared retrieval + token budgets + confidence gate) — most competitors either run one big prompt or run agents independently with no cost control.
3. **Both a polished web console *and* a genuine terminal-first interface**, sharing one authenticated engine — very few products in this space offer both surfaces natively.
4. **A scored action plan**, not just a list of comments — designed for engineering leadership decision-making, not just individual contributor code review.

---

# Prioritized Roadmap

### Quick Wins (1–2 days)
- `.env.example` files + `./scripts/dev.sh` one-command bootstrap (Practical #11)
- Zod validation on the 2–3 highest-traffic routes first (import, chat) (Practical #4, partial)
- First-run empty-state messaging for missing Gemini/Docker config (UX)
- Gemini usage cost-cap: per-user rate limit on `/chat` and `/agents/*` (Security)

### Short-Term Improvements (1–2 weeks)
- Wire workspace AI chat to the real engine (Practical #1 — Critical)
- WebSocket ticket-based auth (Practical #7)
- Retry/backoff wrapper for external calls (Practical #6)
- Consolidate repository view-model shaping (Practical #8)
- Multi-Agent Debate Mode (Innovative #3)

### Medium-Term Features (1–3 months)
- SSE/push status updates end-to-end (Practical #2 — Critical)
- Idempotent status-transition service (Practical #3)
- Integration test suite across the full pipeline (Practical #5)
- Continuum Terminal MCP Server (Innovative #4)
- Continuum Memory v1 (Innovative #1)
- Structured logging + correlation IDs (Practical #10)

### Long-Term Vision (3–12 months)
- Action Plan → PR remediation (Innovative #2)
- Live Repository Health Diff GitHub App (Innovative #5)
- Formal plugin/agent extension interface (Architectural)
- Shared DTO/type generation between engine and client (Architectural)
- Mobile companion as a free Progressive Web App (installable, push notifications via free browser Web Push — no app-store fee, no Apple/Google developer account)

---

# Impact vs Effort Matrix

| Recommendation | User Impact | Eng. Effort | Business Value | Innovation | $ Cost | Overall Priority |
|---|---:|---:|---:|---:|---:|---|
| Wire workspace chat to real engine | 9 | 4 | 8 | 3 | $0 | **Critical** |
| SSE/push status updates | 7 | 5 | 6 | 4 | $0 | **Critical** |
| Gemini cost-cap / rate limiting | 8 | 2 | 7 | 1 | $0 | **Critical** |
| Idempotent status transitions | 6 | 4 | 6 | 2 | $0 | High |
| Zod schema validation | 5 | 3 | 5 | 2 | $0 | High |
| Integration test suite | 5 | 6 | 7 | 2 | $0 (free CI tier) | High |
| Retry/backoff on external calls | 5 | 2 | 5 | 1 | $0 | High |
| WebSocket ticket auth | 4 | 4 | 5 | 2 | $0 | High |
| Continuum Memory | 9 | 7 | 9 | 9 | $0 (self-hosted Postgres/Qdrant) | **High (strategic)** |
| Action Plan → PR | 9 | 8 | 9 | 8 | $0 + variable Gemini calls (capped) | **High (strategic)** |
| Multi-Agent Debate Mode | 6 | 5 | 6 | 8 | $0 + variable Gemini calls (capped) | Medium-High |
| Terminal MCP Server | 7 | 4 | 7 | 9 | $0 | **High (strategic)** |
| GitHub App PR review | 8 | 8 | 9 | 6 | $0 (free GitHub Apps) + variable Gemini calls | Medium-High |
| Consolidate view-model shaping | 3 | 2 | 3 | 1 | $0 | Medium |
| Split oversized components | 3 | 4 | 3 | 1 | $0 | Medium |
| Structured logging + correlation IDs | 4 | 4 | 4 | 2 | $0 (stdout only) | Medium |
| `.env.example` + dev bootstrap | 6 | 1 | 4 | 1 | $0 | **Quick win** |
| Command palette in web console | 5 | 4 | 4 | 3 | $0 | Medium |
| Accessibility audit | 3 | 4 | 3 | 1 | $0 | Low |
| Landing page perf (defer WebGL) | 3 | 3 | 3 | 1 | $0 | Low |

---

# Top 20 Highest-Impact Recommendations

1. Wire the workspace AI chat panel to the real engine (`/api/chat`).
2. Replace status polling with SSE/push updates.
3. Ship Continuum Memory (durable per-repo context).
4. Ship Action Plan → PR remediation.
5. Build the Continuum Terminal MCP Server.
6. Idempotent, job-aware status transition service.
7. Integration test suite covering import → scan → score end-to-end.
8. Zod (or equivalent) schema validation across all API routes.
9. Retry/backoff policy for GitHub, Qdrant, Redis, Gemini calls.
10. WebSocket ticket-based authentication for the sandbox terminal.
11. GitHub App for automatic PR-triggered review (Live Health Diff).
12. Multi-Agent Debate Mode for contested findings.
13. Formal, documented agent plugin interface.
14. Shared DTO/type generation between engine (Pydantic) and client (TS).
15. `.env.example` + one-command dev bootstrap script.
16. Structured logging with cross-service correlation IDs.
17. Command palette (`Cmd+K`) in the web console.
18. Consolidated repository view-model / selector layer.
19. Gemini usage cost-cap and rate limiting on `/chat`/`/agents/*` and public-facing endpoints (the one item that protects the $0 budget itself).
20. First-run guided onboarding for the workspace and missing-config states.

---

# Long-Term Vision

Continuum's durable advantage is the orchestration layer — cost-aware, confidence-gated, multi-agent analysis — not any single UI. The long-term bet should be to make that orchestration layer *ambient*: reachable from the web console, the terminal, MCP-compatible AI tools, and CI/CD, all backed by one growing memory of each repository's history and decisions.

In twelve months, a mature version of Continuum should:
- Know a repository's context well enough to answer "why did we build it this way" from memory, not re-derive it from scratch every session.
- Sit in the PR pipeline automatically, not require a human to open a dashboard.
- Let a team plug in their own agents (compliance rules, internal style guides) without forking the engine.
- Be reachable from whatever AI tool a developer already has open, via MCP, rather than demanding they switch context into Continuum itself.
- Turn every detected finding into an actionable, reviewable PR — closing the loop from *detection* to *remediation* that today stops at a scored list.

The technical foundation laid this session (hardened auth boundary, centralized engine client, a real terminal interface, a working test suite) is exactly the right base to build all of this on without a rewrite — the work ahead is additive, not corrective.

**Every recommendation in this roadmap runs on self-hosted or free-tier infrastructure.** The only variable cost in the entire system is Gemini API usage, and it is already bounded by the orchestrator's existing token budgets (`core/config.py`) plus the new cost-cap/rate-limiting item above. Nothing here requires a credit card.
