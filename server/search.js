import * as cheerio from 'cheerio';

const cleanUrl = (value, base) => {
  try {
    if (typeof value !== 'string' || !value.trim()) return null;
    const url = new URL(value, base);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
};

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
  github: { name: 'GitHub repositories', attempts: [], hosts: ['api.github.com'] },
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
      // Bing sometimes redirects /search while dropping the requested offset or
      // changing the query. Preserve both on same-provider search redirects.
      const current = new URL(url);
      if (current.hostname === 'www.bing.com' && current.pathname === '/search' && next.pathname === '/search') {
        for (const parameter of ['q', 'first']) {
          if (current.searchParams.has(parameter)) next.searchParams.set(parameter, current.searchParams.get(parameter));
        }
      }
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
// An alternate word order can change meaning. Use only for plain keyword
// queries, preserve every word, and disclose the alternate query to the user.
export function alternateKeywordOrder(query) {
  if (!/^[\p{L}\p{N}\s]+$/u.test(query) || /\b(?:OR|AND|NOT)\b/i.test(query)) return null;
  const words = query.trim().split(/\s+/);
  if (words.length < 3 || words.length > 12) return null;
  const alternate = [words[words.length - 1], ...words.slice(0, -1)].join(' ');
  return alternate.toLowerCase() === words.join(' ').toLowerCase() ? null : alternate;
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
    const attempts = [
      { url: q => `https://www.bing.com/search?q=${encodeURIComponent(q)}${page > 1 ? `&first=${1 + (page - 1) * 10}&FORM=PERE` : ''}`, parse: parseBingHtml },
      { url: q => `https://www.bing.com/search?q=${encodeURIComponent(q)}${page > 1 ? `&first=${1 + (page - 1) * 10}` : ''}&setlang=en`, parse: parseBingHtml },
    ];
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
        if (results.length) {
          let message = removed ? `${removed} results outside the requested site removed` : '';
          // Only retry if none of the returned snippets match all significant
          // terms. Failed or no-better retries must not discard original results.
          const originalRank = rankResults(query, results);
          const alternate = alternateKeywordOrder(query);
          if (alternate && originalRank.lowRelevanceCount === results.length) {
            try {
              const retryUrl = `https://www.bing.com/search?q=${encodeURIComponent(alternate)}${page > 1 ? `&first=${1 + (page - 1) * 10}&FORM=PERE` : ''}`;
              const retryBody = await fetchProvider(retryUrl, provider.hosts, fetcher, AbortSignal.timeout(5000));
              const retryResults = parseBingHtml(retryBody);
              const retryRank = rankResults(query, retryResults);
              if (retryResults.length && retryRank.lowRelevanceCount < retryResults.length) {
                results = retryResults;
                message = `No close original matches; retried as: ${alternate}`;
              } else {
                message = 'No close matches in titles or snippets; open directly';
              }
            } catch {
              message = 'No close matches in titles or snippets; alternate search unavailable';
            }
          }
          return { key, name: provider.name, status: 'ok', count: results.length, ...(message ? { message } : {}), results };
        }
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
