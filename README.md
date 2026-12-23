# BrewDial

Agent-friendly coffee recipe and dial-in system.

BrewDial records brewing recipes, bean/gear metadata, and tasting feedback so a
human and an AI agent can iterate on the next brew together. The system is
agent-agnostic — it does not assume any specific agent runtime or chat product.

The service is **operated under access control**, not a mass-market public
product. The web UI sits behind Cloudflare Access; the health endpoints on the
API host respond publicly for ops checks.

## Status

Deployed and operated by the author with restricted web access:

| Surface | Host | Notes |
|---|---|---|
| Web UI (React SPA) | `brewdial.robinco.dev` | Behind Cloudflare Access (login required) |
| HTTP API | `api.brewdial.robinco.dev` | `GET /api/health` is public; most routes need identity or agent token |
| App-in-Toss mini-app | (same domain/API layer) | Built; store/public launch is **not** complete |

Continuous Integration (typecheck, lint, tests with a MySQL 8.4 service container)
runs on pull requests. Continuous **deployment** automation is still being built.

## Architecture

Five workspace packages, one HTTP contract, three trust boundaries.

```mermaid
flowchart LR
  subgraph clients [Clients]
    WEB[React SPA<br/>Cloudflare Workers Static Assets]
    MINI[App-in-Toss mini-app<br/>React / Vite]
    AGENT[AI agents]
  end

  subgraph edge [Edge]
    CF_ACCESS[Cloudflare Access]
    CF_TUNNEL[Cloudflare Tunnel]
  end

  subgraph origin [Origin API host]
    API["apps/api — Node / Hono<br/>/api/* and /* dual mount"]
    DB[(HeatWave MySQL)]
  end

  subgraph packages [Shared libraries]
    SHARED["packages/shared<br/>types + validation"]
  end

  subgraph mcp [Agent process]
    MCP["apps/mcp — MCP server stdio<br/>tools → HTTP agent surface"]
  end

  WEB --> CF_ACCESS
  CF_ACCESS --> WEB
  WEB -->|HTTPS| API
  MINI -->|HTTPS| API
  AGENT --> MCP
  MCP -->|Bearer AGENT_TOKEN<br/>/api/agent/*| CF_TUNNEL
  CF_TUNNEL --> API
  API --> DB
  API -. parity fixtures .- SHARED
  MINI --> SHARED
  MCP --> SHARED
```

### Trust boundaries (why the stack looks like this)

BrewDial did not start here. Each move was a deliberate cut of a trust boundary:

1. **Local document store** — Early MVP used a document DB on a laptop to prove
   the recipe → feedback → agent-context loop with minimal ceremony.
2. **Hosted Postgres + client-direct access** — Data moved to PostgreSQL so
   relations (recipes, beans, gear, ownership) could be enforced. Browser and
   MCP clients talked to the database with separate roles. That worked, but put
   authorization policy next to the data plane and gave clients a direct path
   into storage.
3. **Own API + origin isolation (current)** — An API of its own now owns every write
   path. Clients no longer hold database credentials. The API process and
   bind to localhost on the origin host; **Cloudflare Tunnel** is the
   only ingress. Edge auth (Cloudflare Access for humans), **user identity** on
   `/me/*`, and a separate **agent bearer token** on `/api/agent/*` are different
   gates — an agent cannot impersonate a user session, and a browser cannot call
   the agent surface without the token.

Cutover was staged by consumer (web SPA, then MCP, then mini-app share the same
API contract) rather than a single big-bang flip, so each client could move when
its path was verified. The production API is the Node service in `apps/api`, backed by HeatWave MySQL.
Its HTTP contract tests run against the Node service in CI.

### Workspace layout

```text
apps/
  api/        # @brewdial/api — Hono Node HTTP API (production)
  mcp/        # @brewdial/mcp — MCP server (stdio bin; also served by apps/api at /mcp)
  miniapp/    # @brewdial/miniapp — React + Vite SPA (+ App-in-Toss build)
packages/
  db/         # @brewdial/db — Kysely repositories + MySQL migrations (migrations-mysql/)
  shared/     # @brewdial/shared — shared types, schemas, pure domain logic
```

Notable API details:

- Routes are mounted at **both** `/api/*` and `/*`. MCP and ops use the `/api`
  prefix; the mini-app/web client base URL omits it.
- `GET /api/health` — process liveness (no DB).
- `GET /api/db/health` — `SELECT 1` against MySQL.
- `/api/agent/*` — agent/admin writes; requires `Authorization: Bearer <AGENT_TOKEN>`.

MCP tools: `create_recipe`, `update_recipe`, `archive_recipe`,
`set_recipe_parent`, `supersede_recipe`, `find_bean`, `list_beans`,
`update_bean_attributes`, `list_grinders`, `list_drippers`, `list_brews`,
`get_brew`, `link_xbloom_recipe`, `get_recent_context`, `get_recipe_context`,
`review_recipe`, `create_feedback`, `update_feedback`, `update_preferences`.
The MCP client adds the server name as a namespace, so no prefix is needed.

The same tools are served two ways: the stdio bin in `apps/mcp`, and Streamable
HTTP at `/mcp` on the API, which is behind Cloudflare Access (setup:
`docs/runbooks/mcp-chatgpt.md`).

The server is also importable as `@brewdial/mcp/server`, which exports
`createBrewdialMcpServer(api, opts?)`. Pass `fetchImpl` in `api` to route every
API call through a custom transport.

Bean preference recommendations use a **deterministic scoring model** over
structured bean attributes, save history, and the operator's own feedback — not
an opaque LLM call — so match reasons stay inspectable.

### One behavior, several copies

`packages/shared` is the source of truth for domain rules (types, validation,
recommendation scoring, grinder and dripper conversion). Two other places must
behave the same way, and CI checks both:

- **Mini-app copy.** The App-in-Toss `ait` build cannot resolve workspace
  packages, so `apps/miniapp/src/lib/domain/*` is a generated copy of
  `packages/shared/src`. Do not edit it: change `packages/shared`, run
  `pnpm domain:sync` and commit the result. `pnpm domain:check` fails CI when the
  copy is stale.
- **HTTP contract.** The Vitest suites in `apps/api/src/routes` run against the
  Node API on MySQL 8.4.

## Requirements

- Node.js ≥ 22
- pnpm 10.33.2 (pinned via `packageManager` in root `package.json`)
- MySQL 8.4 for API/DB integration tests and local API runs
  (`DATABASE_URL` must be a `mysql://` URL pointing at a migrated database)

## Local development

```bash
pnpm install
```

### Build order (required before API work)

Workspace packages resolve through `dist/`. **`@brewdial/api` tests and runtime
imports need `@brewdial/shared` and `@brewdial/db` built first** (the api test
script does not build them for you):

```bash
pnpm --filter @brewdial/shared build
pnpm --filter @brewdial/db build
pnpm --filter @brewdial/api build   # optional; needed for a compiled API start
```

`pnpm build` runs every workspace `build`, including the App-in-Toss mini-app
(`ait build`), which **requires** `VITE_API_BASE_URL` in the environment (or a
repo-root `.env`). For day-to-day backend work, prefer the filter commands
above. To build the web static assets:

```bash
export VITE_API_BASE_URL=https://api.brewdial.robinco.dev
pnpm web:build    # Vite SPA → apps/miniapp/dist (Cloudflare Workers assets)
# or full monorepo build with the same env:
pnpm build
```

### Environment

Copy `.env.example` for client-side values. API / MCP need process env (never
commit real secrets):

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | api, db migrations/tests | MySQL connection string, `mysql://` only (HeatWave in production) |
| `PORT` | api | Listen port (default `3020`) |
| `HOST` | api | Bind address (default `127.0.0.1`) |
| `AGENT_TOKEN` | api (`/api/agent/*`), mcp | Bearer token for the agent surface |
| `API_BASE_URL` | mcp | API origin, e.g. `https://api.brewdial.robinco.dev` |
| `VITE_API_BASE_URL` | miniapp (build-time) | API base the SPA calls |

Apply migrations before integration tests or a local API that hits the DB:

```bash
export DATABASE_URL='mysql://USER@localhost:3306/brewdial_test'
pnpm db:migrate
```

### Run services

```bash
# Production API: Node / Hono (default http://127.0.0.1:3020)
export DATABASE_URL='mysql://USER@localhost:3306/brewdial_dev'
export AGENT_TOKEN='dev-only-token'
pnpm api:dev

# Web SPA (Vite) — points at VITE_API_BASE_URL
pnpm dev

# MCP server (stdio; needs API_BASE_URL + AGENT_TOKEN)
pnpm mcp:dev
```

Health check against a running local API:

```bash
curl -sS http://127.0.0.1:3020/api/health
# {"ok":true,"service":"brewdial-api","ts":"..."}

curl -sS http://127.0.0.1:3020/api/db/health
# {"ok":true,"db":"up"}
```

Production-shaped check (public, no secrets):

```bash
curl -sS https://api.brewdial.robinco.dev/api/health
```

## Test, typecheck, lint

```bash
# 1) Shared libraries must be in dist/ before api/db integration suites
pnpm --filter @brewdial/shared build
pnpm --filter @brewdial/db build

# 2) Schema for integration tests
export DATABASE_URL='mysql://USER@localhost:3306/brewdial_test'
pnpm db:migrate

# 3) Gate commands (same shape as CI)
pnpm check    # tsc --noEmit where each package defines `check`
pnpm lint     # per-package lint scripts (some are intentional no-ops)
pnpm test     # Vitest across workspaces
```

**Integration tests** in `@brewdial/api` and `@brewdial/db` require
`DATABASE_URL` and a migrated schema. Without it, those suites fail at pool
creation — unit tests in `@brewdial/shared`, `@brewdial/mcp`, and much of the
mini-app still run.

CI (`.github/workflows/ci.yml` on `main`) provisions MySQL 8.4, runs
`pnpm db:migrate`, then `pnpm check` / `pnpm lint` / `pnpm test` on every PR.

Targeted commands:

```bash
pnpm --filter @brewdial/shared test
pnpm --filter @brewdial/mcp test
pnpm --filter @brewdial/miniapp test

export DATABASE_URL='mysql://USER@localhost:3306/brewdial_test'
pnpm --filter @brewdial/shared build
pnpm --filter @brewdial/db build
pnpm db:test
pnpm api:test
```

## Product surface (brief)

- **Recipes** with pour steps, grind structure, dripper portability metadata, and
  lineage (`supersede` / archive).
- **Beans** with structured tasting attributes for recommendation scoring.
- **Gear registries** (grinders, drippers) so agent-written names match what the
  UI can convert and warn on.
- **Feedback** (ratings, tags, free text) attached to recipe codes (`COF-NNNN`).
- **Agent context** tools that return recent recipes, feedback, and guidance
  without calling an LLM inside the API.

## License

[MIT](./LICENSE) © 2026 mgh3326
