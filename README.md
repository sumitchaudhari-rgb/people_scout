<div align="center">

<img src="public/logo-mark.png" alt="" width="72" height="72" />

# PeopleScout

**Open-source AI people search engine.** Describe who you are looking for in plain English, get matching professionals in seconds, then generate a research brief that cites every claim.

Built on [Bright Data Business Search](https://brightdata.com/products/business-search-api) and the [Bright Data MCP](https://docs.brightdata.com/products/mcp-server/overview).

[Quick start](#quick-start) · [How it works](#how-it-works) · [API](#api) · [Configuration](#configuration) · [Development](#development)

</div>

---

## What it does

- **Plain-English people search.** Type "AI engineers in Tel Aviv with startup experience". Business Search turns the sentence into a structured query over hundreds of millions of professional profiles and returns matching people as structured records: title, employer, location, experience, past roles, education.
- **Automatic search fallbacks.** Falls back to web search (Tavily or Bright Data MCP) when Business Search access is unavailable, and to public developer discovery (DuckDuckGo, GitHub, Stack Overflow) when no search API keys are configured.
- **Two search modes.** **Smart** reranks candidates and returns the 10 best matches in about 2-3 seconds. **Instant** returns up to 50 matches in a second or two.
- **Cited research briefs.** One click searches the public web for the person, reads the top pages, drops pages about other people with the same name, and streams a brief where every claim links to its source.
- **Local SQLite persistence.** People records, search cache, search history, and research reports are persisted locally via Node's built-in `node:sqlite` (`data/peoplescout.db`) alongside browser `localStorage`.

## Quick start

Requirements: Node.js 22.13 or later (for built-in `node:sqlite`), and optionally a [Bright Data API key](https://brightdata.com/cp/setting/users) with Business Search access (or a [Tavily API key](https://app.tavily.com/home)). Business Search is in beta: [request access](https://brightdata.com/products/business-search-api) with a business email if your account does not have it yet. Basic search also runs without search keys via public developer sources.

```bash
git clone https://github.com/sumitchaudhari-rgb/people_scout.git
cd people_scout
npm install
cp .env.example .env.local   # add BRIGHTDATA_API_KEY and/or TAVILY_API_KEY
npm run dev
```

Open http://localhost:3000 and search.

To enable research briefs, also set an LLM key in `.env.local`. The default model uses OpenRouter:

```bash
LLM_MODEL=openrouter/openrouter/free
OPENROUTER_API_KEY=sk-or-...
```

Search works without an LLM key. The profile page shows which key is missing.

## How it works

```
Search                                     Research brief
──────                                     ──────────────
"AI engineers in Tel Aviv"                 profile ID
        │                                       │
        ▼                                       ▼
POST /search/people  (Smart or Instant)    Business Search lookup (Ludicrous, by ID)
        │                                       │
        ▼                                       ▼
ranked people records                      search_engine  ×2 queries ─┐  Bright Data MCP
                                           web_fetch      ×6 pages   ─┘  (hosted)
                                                │
                                                ▼
                                           LLM: is this page about the same person?
                                                │ keep matches, number them [1]..[n]
                                                ▼
                                           LLM: stream a cited brief (SSE)
```

**Search** calls [`POST /search/people`](https://docs.brightdata.com/products/business-search/people-search) with the user's sentence when Bright Data Business Search is available. Smart mode reranks candidates by how well each record answers the request; Instant mode returns the matches of one structured query. The app requests only the fields it renders. If Business Search returns 403 or is unconfigured while `TAVILY_API_KEY` is set, it falls back to web search (Tavily or Bright Data MCP), and if no search keys are configured, to unauthenticated public developer search.

**Profiles** load from the local SQLite cache, with an exact Ludicrous-mode lookup on `linkedin_person_id` (or the active fallback provider) when not yet cached.

**Research** runs on the server and streams progress to the browser as server-sent events:

1. Two web searches: name plus current employer, and name plus title.
2. Social profile sites are skipped and results are deduplicated. The top 6 pages are fetched as Markdown through the hosted Bright Data MCP (`search_engine`, `web_fetch`), which needs only your API key.
3. The LLM checks each page against the profile and drops pages about someone else with the same name.
4. The LLM writes the brief from the profile and the kept pages, citing each claim as `[n]`.

Page content from the web is treated as untrusted data in every prompt.

## API

All routes are JSON in, JSON out, except research, which streams.

| Route | Body / params | Returns |
| --- | --- | --- |
| `POST /api/search` | `{ "query": "...", "mode": "smart" \| "instant", "limit"?: 1-100 }` | `{ people, mode, query, matched, coveragePercent, source?, reqId?, tookMs }` |
| `GET /api/people/{id}` | profile ID from a search result | `{ person }`, or 404 |
| `POST /api/research` | `{ "personId": "..." }` | `text/event-stream` of `step`, `profile`, `source`, `delta`, `done` or `error` events |
| `GET /api/history` | optional `?personId={id}` | `{ searches, reports }` or `{ report }` |
| `DELETE /api/history` | `?kind=searches\|reports` | `{ ok: true }` |
| `GET /api/status` | none | which features are configured (never key values) |

```bash
curl -s localhost:3000/api/search \
  -H 'content-type: application/json' \
  -d '{"query":"product managers in Berlin with fintech experience","mode":"instant","limit":20}'
```

Queries are 2 to 200 characters. Smart returns at most 10 people per request; Instant at most 100.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `BRIGHTDATA_API_KEY` | Recommended | Business Search and the Bright Data MCP |
| `TAVILY_API_KEY` | No | Optional fast fallback for people search and research when Business Search is unavailable |
| `LLM_MODEL` | No | `provider/model`; `openrouter`, `anthropic`, `openai` or `google`. Default `openrouter/openrouter/free` |
| `OPENROUTER_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` | For briefs | Key for the provider in `LLM_MODEL` |
| `BASIC_AUTH` | No | `user:password`. Turns on HTTP Basic auth for every page and API route |
| `DATABASE_PATH` | No | Path to the SQLite database file (defaults to `data/peoplescout.db`) |

### Costs

Business Search bills per search: $2 per 1,000 Instant searches (up to 100 results each) and $3 per 1,000 Smart searches (up to 10 results each). Rejected and rate-limited requests are not billed. See [Business Search pricing](https://docs.brightdata.com/products/business-search/pricing). A research brief adds one profile lookup, two web searches, up to six page fetches and up to seven LLM calls.

### Deploying

PeopleScout is a standard Next.js app and runs anywhere Node.js runs. **Set `BASIC_AUTH` before exposing it publicly**: anyone who can reach the app spends your Bright Data, Tavily, and LLM credits. A research brief streams for a minute or more, so use a host that allows long-running responses (`maxDuration` is set to 300 seconds).

## Development

```bash
npm run dev         # dev server
npm run check       # lint + typecheck + unit tests
npm run build       # production build
LIVE_TESTS=1 BRIGHTDATA_API_KEY=... npm test -- test/live.test.ts   # live API checks
```

```
src/
├── app/
│   ├── page.tsx                 # home
│   ├── search/page.tsx          # results
│   ├── people/[id]/page.tsx     # profile + research brief
│   ├── history/page.tsx         # searches and briefs persisted in SQLite + browser
│   └── api/                     # search, people, research (SSE), history, status
├── controllers/                 # request validation and HTTP responses
├── services/                    # search, profile, research, history, LLM, status orchestration
├── adapters/                    # Bright Data, Tavily/MCP, free-search, and LLM adapters
├── repositories/                # SQLite persistence for people, search cache/history, reports
├── providers/                   # dependency container and provider selection
├── db/                          # node:sqlite connection and schema initialization
├── lib/
│   ├── brightdata/
│   │   ├── business-search.ts   # Business Search client: retries, errors, field list
│   │   └── mcp.ts               # hosted Bright Data MCP: search_engine, web_fetch
│   ├── tavily/client.ts         # Tavily web search & extract fallback client
│   ├── research/pipeline.ts     # search → fetch → verify → cited brief
│   ├── people/                  # Person type, normalization, LinkedIn SERP, free search
│   └── llm.ts                   # provider-agnostic model selection
├── components/                  # UI
└── proxy.ts                     # optional Basic auth
test/                            # Vitest unit tests + opt-in live tests
```

## Responsible use

PeopleScout surfaces public professional information. Use it for legitimate purposes such as recruiting, sales research and due diligence, follow the laws that apply to you (including GDPR and CCPA), honor opt-out requests, and review records before acting on them. See Bright Data's [acceptable use policy](https://docs.brightdata.com/general/policy/acceptable-use-policy).

## Contributing

Issues and pull requests are welcome. Run `npm run check` before opening a PR.

## License

[MIT](LICENSE)
