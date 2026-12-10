# Research: Free / No-API-Key People Search Approaches

This document evaluates options for implementing a free, no-API-key people search (e.g., querying `"java developer"` and returning top LinkedIn or professional profiles) against primary sources.

---

## 1. `linkedin-scraper` (PyPI / `joeyism/linkedin_scraper` v3.x)

- **PyPI:** https://pypi.org/project/linkedin-scraper/
- **GitHub:** https://github.com/joeyism/linkedin_scraper

### What v3.x Actually Provides
Version `3.0.0+` is a breaking rewrite from Selenium to **async Playwright** and **Pydantic** models (legacy Selenium users must pin `linkedin-scraper==2.11.2`) ([PyPI](https://pypi.org/project/linkedin-scraper/), [GitHub](https://github.com/joeyism/linkedin_scraper)).

The root package exposes:
- `BrowserManager` — async Playwright lifecycle and session persistence (`load_session`, `save_session`).
- `PersonScraper` — scrapes a **single profile by direct URL** (`await scraper.scrape("https://www.linkedin.com/in/username")`), returning structured Pydantic fields (name, headline, location, about, work experiences, education, skills).
- `CompanyScraper` — scrapes a **company page by direct URL** (`https://www.linkedin.com/company/...`).
- `CompanyPostsScraper` — scrapes posts from a **company posts URL** (`https://www.linkedin.com/company/.../posts/`).
- `JobScraper` — scrapes a **job listing by direct URL**.
- `JobSearchScraper` — searches LinkedIn **jobs** by keyword and location (`await scraper.search(keywords=..., location=...)`).

### Does It Support Keyword People Search?
**No.** `linkedin-scraper` v3.x has a `JobSearchScraper`, **not** a `PersonSearchScraper` or `PeopleSearchScraper` ([GitHub](https://github.com/joeyism/linkedin_scraper)). To use `PersonScraper`, you must already have the `linkedin.com/in/...` profile URLs from another discovery source.

### Does It Require LinkedIn Login / Cookies?
**Yes.** Scraping LinkedIn profiles requires an authenticated browser session to avoid LinkedIn's login wall / HTTP 999 blocks. `joeyism/linkedin_scraper` provides:
- `wait_for_manual_login(page, timeout=...)` + `browser.save_session("session.json")`
- `login_with_credentials(page, username=..., password=...)` + `browser.save_session("session.json")`
- `await browser.load_session("session.json")` (which restores LinkedIn session cookies such as `li_at`) ([GitHub](https://github.com/joeyism/linkedin_scraper)).

---

## 2. Free / No-API-Key Web Search & SERP Approaches

To discover `linkedin.com/in/*` URLs for a query like `site:linkedin.com/in "java developer"` without a paid SERP API, there are four main approaches—all of which rely on unofficial scraping and face IP/bot-detection limits.

### 2.1 `ddgs` (Python, formerly `duckduckgo-search`)
- **PyPI:** https://pypi.org/project/ddgs/
- **GitHub:** https://github.com/deedy5/ddgs (formerly `deedy5/duckduckgo_search`)
- **Capabilities:** `DDGS().text(query, backend=..., max_results=...)` supports multiple search backends: `duckduckgo`, `bing`, `brave`, `google`, `grokipedia`, `mojeek`, `startpage`, `yandex`, `yahoo`, `wikipedia`, plus `"auto"` (default: `wikipedia` + 3 random engines) and `"all"` ([PyPI](https://pypi.org/project/ddgs/)). Supports custom `headers` and `proxy` (HTTP/SOCKS5/Tor).
- **Rate Limits & Reliability:** Uses unofficial scraping endpoints (e.g., DuckDuckGo's `html.duckduckgo.com` / `lite.duckduckgo.com` / `links.duckduckgo.com/d.js`). Frequently throws `202 Ratelimit` / `DDGSException` when run in tight loops or from cloud/datacenter IPs (AWS, GCP, Azure, Vercel) ([GitHub](https://github.com/deedy5/ddgs)). Multi-backend mode improves resilience, though upstream rate limits on individual backends can still cause partial failures.

### 2.2 DuckDuckGo HTML & Lite Endpoints
- **Endpoints:** `https://html.duckduckgo.com/html/` and `https://lite.duckduckgo.com/lite/`
- **Protection & Reliability:** Non-JavaScript endpoints designed for lightweight clients, but still enforced by automated bot detection ([SearXNG docs](https://docs.searxng.org/)). Requests missing browser-like `User-Agent`, `Referer`, and `Sec-Fetch-*` headers, or originating from datacenter/VPN IPs at high frequency, receive empty responses or DuckDuckGo's duck-image CAPTCHA.

### 2.3 Node.js Search Libraries
- **`duck-duck-scrape`** ([npm](https://www.npmjs.com/package/duck-duck-scrape), [GitHub](https://github.com/Snazzah/duck-duck-scrape)): Zero-key TypeScript wrapper around DuckDuckGo web/instant-answer endpoints. Works for low-volume residential testing, but hits silent failures or rate-limit blocks on datacenter IPs without delays/proxy rotation.
- **`google-sr`** ([npm](https://www.npmjs.com/package/google-sr), [GitHub](https://github.com/typicalninja/google-sr)): Zero-key Google SERP parser, **now marked as deprecated by its maintainer** ([GitHub](https://github.com/typicalninja/google-sr)). Google aggressively blocks unauthenticated SERP requests with HTTP 429 and CAPTCHAs.

### 2.4 Direct Google / Bing SERP via Playwright
- **Anti-Bot Protections:** Out-of-the-box headless Playwright sets `navigator.webdriver = true`, lacks standard browser plugins/codecs, and—when run from datacenter IPs—triggers immediate Google reCAPTCHA or Bing bot challenges.
- **Reliability:** Even with stealth patches (`--disable-blink-features=AutomationControlled`, `add_init_script` overrides, `storage_state` persistence, and randomized delays), scraping Google/Bing SERPs reliably without rotating residential proxies and CAPTCHA solvers is fragile and unsuitable for high-volume production use.

---

## 3. Public / Free People & Developer APIs (Complementary / Fallback Sources)

Official public APIs do not return LinkedIn profiles directly, but they provide reliable, structured developer/researcher discovery without paid keys.

| Source | Endpoint | Keyless Limit | Free Registered Limit | Search by Skill/Role (`"java developer"`)? |
|---|---|---|---|---|
| **GitHub Users Search** | `GET https://api.github.com/search/users` | **10 req/min** (search), **60 req/hr** (core) | **30 req/min** (search), **5,000 req/hr** (core, free PAT) | **Yes** (`q=java+developer+in:bio+language:java+type:user`, `location:`, `followers:`) |
| **Stack Exchange v2.3** | `GET https://api.stackexchange.com/2.3/tags/{tag}/top-answerers/{period}` | **300 req/day** per IP | **10,000 req/day** (free Stack Apps key) | **Via tags** (`top-answerers` / `top-askers` for `java`; `/2.3/users?inname=` only filters display name) |
| **Wikidata SPARQL** | `POST/GET https://query.wikidata.org/sparql` | Shared anonymous pool (60s timeout; requires `User-Agent`) | N/A | **Limited** (notable/encyclopedic figures only, not general developers) |
| **ORCID Public API** | `https://pub.orcid.org/v3.0/search/` | **25,000 reads/day** per IP (12 req/s, 40 burst) | **100,000 reads/day** (free non-commercial client ID) | **Academic/researchers** (by affiliation, keyword, name) |
| **OpenAlex Authors** | `https://api.openalex.org/authors` | ~10 req/sec, tiny shared IP daily pool (~$0.10/day equiv.) | 30 req/sec, $1.01/day free budget (~1k full-text / 10k filtered/day) | **Academic/researchers** (by concept/topic/institution) |

### Key Implementation Details for Developer Discovery
- **GitHub REST API** ([Search docs](https://docs.github.com/en/rest/search/search#search-users), [Rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), [Users docs](https://docs.github.com/en/rest/users/users#get-a-user)):
  - `GET /search/users?q=java+in:bio+language:java+type:user` returns `login`, `html_url`, `avatar_url`, and `score`.
  - Rich profile fields (`name`, `company`, `blog`, `location`, `email`, `hireable`, `bio`, `twitter_username`, `public_repos`, `followers`) require a follow-up `GET /users/{username}` call (counted against the 60 req/hr unauthenticated core limit, or 5,000 req/hr with a free PAT).
- **Stack Exchange API v2.3** ([Users docs](https://api.stackexchange.com/docs/users), [Top Answerers docs](https://api.stackexchange.com/docs/top-answerers-on-tag), [Throttle docs](https://api.stackexchange.com/docs/throttle), [Filters docs](https://api.stackexchange.com/docs/filters)):
  - `/2.3/users` supports `inname=` (substring match on `display_name`), not bio/skill search.
  - To discover top developers by technology (e.g., `java`), query `GET /2.3/tags/java/top-answerers/all_time?site=stackoverflow` (returns top 20 `tag_score` entries with `user`, `score`, `post_count`).
  - Clients must never exceed 30 req/sec and must honor the `backoff` field in responses.
- **Wikidata SPARQL** ([Endpoint](https://query.wikidata.org/sparql), [Wikimedia User-Agent Policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)):
  - Requires a descriptive `User-Agent` header (e.g., `MyApp/1.0 (https://example.com; contact@example.com)`); default library User-Agents (`python-requests`, `curl`) are throttled or blocked with `429 Too Many Requests`.

---

## 4. Comparison & Recommended Architecture

- **If the goal is strictly LinkedIn profiles (`linkedin.com/in/*`) with zero paid keys:**
  - `linkedin-scraper` v3.x **cannot** search for people by keyword; it only scrapes known profile URLs and requires a logged-in LinkedIn session (`li_at` cookie).
  - Discovery must come from a SERP layer (e.g., `ddgs` querying `site:linkedin.com/in "java developer"`), which works best in local/residential environments with delays/backoff, but is prone to `202 Ratelimit` / CAPTCHAs on cloud/datacenter hosting.
- **If the goal is reliable, zero-key / free-tier professional developer discovery:**
  - Combine **GitHub Users Search API** (`language:java`, `in:bio`, `location:`) + **Stack Exchange `/tags/{tag}/top-answerers`** as primary structured sources, and treat unauthenticated web SERP scraping (`ddgs` / DDG HTML) as an optional best-effort enrichment/discovery fallback with graceful rate-limit handling.
