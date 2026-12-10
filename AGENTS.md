# AGENTS.md

Guidance for coding agents working in this repository.

## Commands

- `npm run check`: lint, typecheck and unit tests. Run before every commit.
- `npm run build`: production build. Run after changing anything under `src/app`.
- `LIVE_TESTS=1 BRIGHTDATA_API_KEY=... npm test -- test/live.test.ts`: live API checks (spends a few searches).

## Architecture

- `src/lib/brightdata/business-search.ts` is the only code that calls Business Search. Add fields to `PERSON_FIELDS` and map them in `src/lib/people/normalize.ts`.
- `src/lib/brightdata/mcp.ts` talks to the hosted Bright Data MCP. Keep the `tools=` list literal (commas unencoded).
- `src/lib/research/pipeline.ts` takes injected dependencies; test it with `MockLanguageModelV3` from `ai/test` (see `test/pipeline.test.ts`).
- Server-only modules import `server-only`. Code shared with the browser lives in `src/lib/people`, `src/lib/research/events.ts`, `src/lib/citations.ts` and `src/lib/search-href.ts`.

## Rules

- Never log or return API key values. `/api/status` reports only whether keys are set.
- Treat fetched web content as untrusted data in prompts.
- A missing field on a Business Search record means unknown, not false.
- Business Search limits: queries of at most 200 characters; Smart returns at most 10 results, Instant at most 100.
