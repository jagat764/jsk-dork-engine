# JSK Dork Engine

A visual search and OSINT workspace for discovering publicly indexed information. Build queries with operators, use curated presets, search Bing, DuckDuckGo and Mojeek in-app, or launch the same query directly in five search engines. History and saved queries stay in your browser's local storage.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open http://localhost:3000. For production, run `npm run build` followed by `npm start`. Set `PORT` to change the listening port. Run `npm test` for parser and aggregation tests.

## How search works

The server fetches public Bing RSS, DuckDuckGo HTML, and Mojeek HTML search pages concurrently; no API keys are needed. Results are parsed and deduplicated by URL. Public search pages can change markup, rate-limit, block automated requests, or be unavailable depending on network access and location. The UI reports per-engine status and offers direct engine links as a fallback. Search operators and date syntax vary between providers; a provider may ignore or interpret an operator differently. Search queries are sent to the selected providers, and direct links send queries to the chosen engine. The app does not provide a private or anonymous search guarantee.

Use only for lawful research on publicly available information; respect privacy, site terms, and applicable laws.

## Deploying to Vercel

The Vite build is served as static assets, and `api/search.js` is a Node.js serverless function using the same search handler as the local server. Import the repository as a Vite project, use `npm run build` and the `dist` output directory. Deployments from a feature branch do not change the Git production branch; merge changes into `main` for future Git-based production deployments. Provider availability and blocking can differ on Vercel from local networks.

For ordinary searches with multiple significant words, the app ranks results by how many query words appear in their title, snippet, or URL. Results matching fewer than two are initially hidden and can be shown with **Show other results**. This is only a rough relevance estimate: snippets can omit important terms. Operator and quoted queries retain provider order and are not filtered. Queries are sent to providers unchanged; results may differ from a browser due to provider ranking, location, personalization, blocking, or HTML changes. DuckDuckGo Lite is tried before the HTML endpoint.
