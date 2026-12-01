import * as cheerio from 'cheerio';

const cleanUrl = (value, base) => {
  try {
    if (typeof value !== 'string' || !value.trim()) return null;
    const url = new URL(value, base);
    const target = /(^|\.)duckduckgo\.com$/i.test(url.hostname) ? url.searchParams.get('uddg') : null;
    const final = target ? new URL(target) : url;
    return ['http:', 'https:'].includes(final.protocol) ? final.href : null;
  } catch { return null; }
};

export function parseBing(body) {
  const $ = cheerio.load(body, { xmlMode: true });
  return $('item').map((_, el) => {
    const item = $(el);
    return { title: item.find('title').first().text().trim(), url: cleanUrl(item.find('link').first().text().trim()), snippet: item.find('description').first().text().trim(), source: 'Bing' };
  }).get().filter(x => x.title && x.url);
}
export function parseBingHtml(body) {
  const $ = cheerio.load(body);
  return $('li.b_algo').map((_, el) => {
    const item = $(el); const link = item.find('h2 a').first();
    let href = link.attr('href');
    try {
      const url = new URL(href, 'https://www.bing.com');
      if (/(^|\.)bing\.com$/i.test(url.hostname)) {
        const encoded = url.searchParams.get('u');
        if (!encoded?.startsWith('a1')) return null;
        href = Buffer.from(encoded.slice(2), 'base64url').toString('utf8');
      }
    } catch { return null; }
    return { title: link.text().trim(), url: cleanUrl(href), snippet: item.find('.b_caption p, .b_snippet, p').first().text().trim(), source: 'Bing' };
  }).get().filter(x => x.title && x.url);
}
// Only enforce a simple positive site: restriction. Complex Boolean expressions,
// quoted operators, wildcards and paths cannot safely be treated as AND filters.
export function filterSimpleSite(query, results) {
  if (/["()]/.test(query) || /\b(?:OR|NOT)\b/i.test(query)) return { results, removed: 0 };
  const tokens = query.trim().split(/\s+/);
  const sites = tokens.filter(token => /^site:/i.test(token));
  if (sites.length !== 1 || tokens.some(token => /^[-+]site:/i.test(token))) return { results, removed: 0 };
  const match = /^site:([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)$/i.exec(sites[0]);
  if (!match || !match[1].includes('.') || match[1].includes('..')) return { results, removed: 0 };
  const site = match[1].toLowerCase();
  const filtered = results.filter(result => {
    const host = new URL(result.url).hostname.toLowerCase().replace(/\.$/, '');
    return host === site || host.endsWith(`.${site}`);
  });
  return { results: filtered, removed: results.length - filtered.length };
}
export function parseDuckDuckGo(body) {
  const $ = cheerio.load(body);
  return $('.result').map((_, el) => {
    const item = $(el); const link = item.find('.result__a').first();
    return { title: link.text().trim(), url: cleanUrl(link.attr('href'), 'https://duckduckgo.com'), snippet: item.find('.result__snippet').first().text().trim(), source: 'DuckDuckGo' };
  }).get().filter(x => x.title && x.url);
}
export function parseDuckDuckGoLite(body) {
  const $ = cheerio.load(body);
  return $('a.result-link').map((_, el) => {
    const link = $(el);
    const row = link.closest('tr');
    // Lite displays a result link and its snippet in separate table rows.
    const snippet = row.nextAll('tr').toArray().reduce((found, next) => {
      if (found.done) return found;
      const node = $(next);
      if (node.find('a.result-link').length) return { ...found, done: true };
      const text = node.find('.result-snippet').first().text().trim();
      return text ? { text, done: true } : found;
    }, { text: '', done: false }).text;
    return { title: link.text().trim(), url: cleanUrl(link.attr('href'), 'https://duckduckgo.com'), snippet, source: 'DuckDuckGo' };
  }).get().filter(x => x.title && x.url);
}
export function parseMojeek(body) {
  const $ = cheerio.load(body);
  return $('.results-standard li').map((_, el) => {
    const item = $(el); const link = item.find('a.title').first();
    return { title: link.text().trim(), url: cleanUrl(link.attr('href'), 'https://www.mojeek.com'), snippet: item.find('.s, p').first().text().trim(), source: 'Mojeek' };
  }).get().filter(x => x.title && x.url);
}
export function parseWiby(body) {
  const $ = cheerio.load(body);
  return $('blockquote').map((_, el) => {
    const item = $(el); const link = item.find('a.tlink').first();
    const url = cleanUrl(link.attr('href'));
    const title = link.text().trim();
    const snippets = item.find('p').not('.url').map((_, p) => $(p).text().trim()).get().filter(text => text && text !== title);
    return { title, url, snippet: snippets.join(' ').trim(), source: 'Wiby' };
  }).get().filter(result => result.title && result.url);
}

// GitHub search is a repository index, not a general web or code-file search.
export function githubQuery(query) {
  let value = query.trim();
  value = value.replace(/(^|\s)site:github\.com(?=\s|$)/ig, '$1').trim();
  if (!value || /[:()]/.test(value) || /(?:^|\s)[+-]/.test(value) || /\b(?:OR|AND|NOT)\b/.test(value)) return null;
  return value;
}
export function parseGithub(body) {
  const data = JSON.parse(body);
  if (!Array.isArray(data.items)) throw new Error('Invalid GitHub response');
  const results = data.items.map(item => {
    const url = cleanUrl(item.html_url);
    if (!url || new URL(url).hostname !== 'github.com' || typeof item.full_name !== 'string') return null;
    return { title: item.full_name, url, snippet: typeof item.description === 'string' ? item.description : '', source: 'GitHub repositories' };
  }).filter(Boolean);
  return { results };
}
const providers = {
  bing: { name: 'Bing', attempts: [], hosts: ['www.bing.com'] },
  duckduckgo: { name: 'DuckDuckGo', attempts: [
    { url: q => `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, parse: parseDuckDuckGoLite },
    { url: q => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, parse: parseDuckDuckGo },
  ], hosts: ['lite.duckduckgo.com', 'html.duckduckgo.com', 'duckduckgo.com'] },
  wiby: { name: 'Wiby', attempts: [{ url: q => `https://wiby.me/?q=${encodeURIComponent(q)}`, parse: parseWiby }], hosts: ['wiby.me'] },
  github: { name: 'GitHub repositories', attempts: [], hosts: ['api.github.com'] },
  mojeek: { name: 'Mojeek', attempts: [{ url: q => `https://www.mojeek.com/search?q=${encodeURIComponent(q)}`, parse: parseMojeek }], hosts: ['www.mojeek.com'] },
};

class ProviderError extends Error {
  constructor(kind, status) { super(kind); this.kind = kind; this.status = status; }
}

function isChallenge(body) {
  return /(?:captcha|verify you are human|verification required|unusual traffic|automated (?:requests|queries)|anomaly-modal|altcha)/i.test(body);
}

// Follow only a small number of HTTPS redirects within the provider's allowlist.
async function fetchProvider(url, hosts, fetcher, signal) {
  for (let redirects = 0; redirects <= 2; redirects++) {
    const isBingHtml = new URL(url).hostname === 'www.bing.com' && !new URL(url).searchParams.has('format');
    const response = await fetcher(url, { headers: { 'User-Agent': isBingHtml ? 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' : 'Mozilla/5.0 (compatible; JSKDorkEngine/1.0)', 'Accept': new URL(url).hostname === 'api.github.com' ? 'application/vnd.github+json' : 'text/html, application/rss+xml, application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' }, signal, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get('location');
      if (!location || redirects === 2) throw new Error('Redirect unavailable');
      const next = new URL(location, url);
      if (next.protocol !== 'https:' || !hosts.includes(next.hostname) || (next.port && next.port !== '443')) throw new Error('Unsafe redirect');
      url = next.href;
      continue;
    }
    if (!response.ok) {
      const kind = [401, 403, 429].includes(response.status) ? 'blocked' : 'http';
      throw new ProviderError(kind, response.status);
    }
    return response.text();
  }
}

// Ranking uses only ordinary query words; never reinterpret dork operators or quoted phrases.
const stopWords = new Set(['a','an','and','are','as','at','be','by','for','from','how','in','is','it','of','on','or','the','to','with']);
export function rankResults(query, results) {
  if (/[":()]/u.test(query) || /(?:^|\s)[+-]/u.test(query) || /\b(?:OR|AND|NOT)\b/.test(query)) return { results, lowRelevanceCount: 0 };
  const words = [...new Set((query.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(word => !stopWords.has(word)))];
  if (words.length < 2) return { results, lowRelevanceCount: 0 };
  const ranked = results.map((result, index) => {
    const text = `${result.title} ${result.snippet} ${result.url}`.toLocaleLowerCase();
    const matched = words.filter(word => text.includes(word)).length;
    return { result: { ...result, lowRelevance: matched < words.length }, matched, index };
  });
  ranked.sort((a, b) => b.matched - a.matched || a.index - b.index);
  return { results: ranked.map(item => item.result), lowRelevanceCount: ranked.filter(item => item.result.lowRelevance).length };
}
export async function metaSearch(query, selected = Object.keys(providers), fetcher = fetch, page = 1) {
  const names = [...new Set(selected)].filter(name => Object.hasOwn(providers, name));
  const responses = await Promise.all(names.map(async key => {
    const provider = providers[key];
    if (key === 'github') {
      const q = githubQuery(query);
      if (!q) return { key, name: provider.name, status: 'unsupported', count: 0, message: 'Only keywords, phrases, and site:github.com supported', results: [] };
      if (page > 40) return { key, name: provider.name, status: 'empty', count: 0, message: 'GitHub exposes at most 1,000 results per search', results: [] };
      try {
        const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=25&page=${page}`;
        const data = parseGithub(await fetchProvider(url, provider.hosts, fetcher, AbortSignal.timeout(8000)));
        return { key, name: provider.name, status: data.results.length ? 'ok' : 'empty', count: data.results.length, ...(data.results.length ? {} : {message: 'No repository results on this page'}), results: data.results };
      } catch (error) {
        const status = error.kind === 'blocked' ? 'blocked' : (error.name === 'TimeoutError' || error.name === 'AbortError') ? 'timeout' : 'error';
        return { key, name: provider.name, status, count: 0, message: status === 'blocked' ? 'Rate limited or blocked' : status === 'timeout' ? 'Timed out' : 'Unavailable', results: [] };
      }
    }
    // Wiby's query language differs from web dork syntax; do not silently drop operators.
    if (key === 'wiby' && (/[\":()]/.test(query) || /(?:^|\s)[+-]/.test(query) || /\b(?:OR|AND|NOT)\b/.test(query))) return { key, name: provider.name, status: 'unsupported', count: 0, message: 'Advanced operators not supported', results: [] };
    if (page > 1 && key === 'duckduckgo') return { key, name: provider.name, status: 'unsupported', count: 0, message: 'Further in-app pages unavailable; open directly', results: [] };
    const attempts = key === 'bing' ? [
      { url: q => `https://www.bing.com/search?q=${encodeURIComponent(q)}${page > 1 ? `&first=${1 + (page - 1) * 10}&FORM=PERE` : ''}`, parse: parseBingHtml },
      { url: q => `https://www.bing.com/search?q=${encodeURIComponent(q)}${page > 1 ? `&first=${1 + (page - 1) * 10}` : ''}&setlang=en`, parse: parseBingHtml },
    ] : page > 1 && key === 'wiby' ? [{ url: q => `https://wiby.me/?q=${encodeURIComponent(q)}&p=${page}`, parse: parseWiby }] : page > 1 && key === 'mojeek' ? [{ url: q => `https://www.mojeek.com/search?q=${encodeURIComponent(q)}&s=${1 + (page - 1) * 10}`, parse: parseMojeek }] : provider.attempts;
    let hadResponse = false; let blocked = false; let timedOut = false; let filteredOut = 0; let statusCode;
    for (const attempt of attempts) {
      try {
        const body = await fetchProvider(attempt.url(query), provider.hosts, fetcher, AbortSignal.timeout(attempts.length > 1 ? 5000 : 8000));
        let results = attempt.parse(body);
        let removed = 0;
        if (key === 'bing' && results.length) {
          const checked = filterSimpleSite(query, results);
          results = checked.results; removed = checked.removed; filteredOut = Math.max(filteredOut, removed);
        }
        if (results.length) return { key, name: provider.name, status: 'ok', count: results.length, ...(removed ? { message: `${removed} results outside the requested site removed` } : {}), results };
        if (filteredOut) { hadResponse = true; continue; }
        if (isChallenge(body)) { blocked = true; continue; }
        hadResponse = true;
      } catch (error) {
        if (error.kind === 'blocked') blocked = true;
        if (error.name === 'TimeoutError' || error.name === 'AbortError') timedOut = true;
        if (Number.isInteger(error.status)) statusCode = error.status;
        /* Try the next endpoint if available. */
      }
    }
    const status = blocked ? 'blocked' : hadResponse ? 'empty' : timedOut ? 'timeout' : 'error';
    if (filteredOut) return { key, name: provider.name, status: 'empty', count: 0, message: 'Bing returned results outside the requested site; open directly', results: [] };
    const messages = { blocked: 'Blocked or verification required', empty: 'No results or unrecognized response', timeout: 'Timed out', error: 'Unavailable' };
    return { key, name: provider.name, status, count: 0, message: messages[status], ...(statusCode ? { statusCode } : {}), results: [] };
  }));
  const seen = new Map();
  for (const response of responses) for (const result of response.results) {
    const canonical = result.url.replace(/\/$/, '');
    if (seen.has(canonical)) {
      const existing = seen.get(canonical);
      if (!existing.sources.includes(result.source)) existing.sources.push(result.source);
    } else seen.set(canonical, { ...result, sources: [result.source] });
  }
  return { page, ...rankResults(query, [...seen.values()]), engines: responses.map(({ results, ...rest }) => rest) };
}
