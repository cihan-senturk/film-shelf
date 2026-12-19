# Film Shelf API (Cloudflare Worker)

A small proxy between the app and TMDB. It keeps the TMDB token secret, accepts calls only from the
app's own origins, caches responses at the edge and returns compact JSON. Free Workers plan is enough
(100,000 requests a day).

## Set up in the Cloudflare dashboard (no command line)

1. **Create the Worker** — *Workers & Pages* → *Create* → *Create Worker* (start from "Hello World"),
   name it `film-shelf-api`, *Deploy*.
2. **Paste the code** — *Edit code*, replace everything with `src/index.js`, *Deploy*.
3. **Add the settings** — the Worker's *Settings* → *Variables and Secrets* → *Add*:
   - `TMDB_TOKEN`, type **Secret**: the TMDB "API Read Access Token" (the long one).
   - `ALLOWED_ORIGINS`, type **Text**: the addresses allowed to use the API, comma-separated, e.g.
     `http://localhost:8000,https://YOUR-NAME.github.io` (scheme + host only, no path, no trailing slash).
   - *Deploy* again so the settings take effect.
4. **Check** — open `https://film-shelf-api.<your-subdomain>.workers.dev/v1/health` in the browser.
   `"tmdb": "ok"` means the token works; `bad_token` / `missing_token` means step 3 needs another look.
5. **Point the app at it** — set `apiBase` in `src/config.js` to the Worker URL (no trailing slash).

## Set up with Wrangler (optional)

```sh
cd worker
npx wrangler login
npx wrangler secret put TMDB_TOKEN
# edit ALLOWED_ORIGINS in wrangler.toml, then:
npx wrangler deploy
```

`wrangler.toml` also enables a rate limit (60 requests per minute per IP) through a Workers
rate-limiting binding.

## Endpoints

| Path | Returns |
|---|---|
| `GET /v1/search?q=…&lang=tr-TR` | up to 12 films: id, titles, year, poster path |
| `GET /v1/movie/{id}?lang=tr-TR` | details, top cast, IMDb id, a few posters (original / localized / alternative) |
| `GET /v1/health` | setup check |

## Tests

```sh
cd worker && npm test     # mocked TMDB, no network needed
```
