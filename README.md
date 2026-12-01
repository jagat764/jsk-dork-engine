# JSK Dork Engine

A visual search and OSINT workspace for publicly indexed information. Search Bing web results and GitHub repositories in-app, or open the query directly in Bing or GitHub. History and saved queries stay in your browser.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open http://localhost:3000. For production run `npm run build` followed by `npm start`. Set `PORT` to change the port. Run `npm test` for parser and aggregation tests.

## Search limitations

Bing HTML and GitHub's repository search API are queried concurrently; no API key is required. GitHub searches repository metadata, not the web or code files, and has rate limits and a 1,000-result maximum. Unsupported GitHub dorks are skipped rather than silently rewritten, except a standalone `site:github.com`, which is compatible with repository search.

Bing may block automated requests, change its markup, ignore dork operators, or repeat results on later pages. The app keeps the requested query and offset on same-host search redirects, filters results outside a simple positive `site:domain` restriction, and reports blocking, unrecognized responses or repeated pages when detectable. Complex Boolean or wildcard queries and other dork constraints cannot be verified locally. Try **Open directly** if Bing is blocked or its results are inaccurate. Its free HTML search is not a reliable API and these mitigations do not guarantee pagination or operator support.

When every Bing result for a plain multi-word query lacks significant terms, the app may retry with the same words in a different order and reports that alternate query. Quoted, Boolean, operator and punctuation-bearing queries are never reordered. This heuristic cannot guarantee relevance or preserve word-order meaning. For ordinary multi-word searches, results missing significant query terms in their title, snippet, or URL are initially hidden under **Show other results**; this is only a rough relevance estimate. Use the source filters to see Bing or GitHub results separately. Queries are sent to the selected sources and are not anonymous.

Use only for lawful research on public information; respect privacy, site terms and applicable laws.

## Deploying to Vercel

The Vite build is served as static assets, and `api/search.js` is a Node serverless function using the same handler as the local server. Import the repository as a Vite project, use `npm run build` and the `dist` output directory. Provider availability can differ on Vercel from local networks. Merge branch changes into `main` for subsequent Git-based production deployments.
