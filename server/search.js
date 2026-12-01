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
const providers = {
  bing: { name: 'Bing', attempts: [{ url: q => `https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`, parse: parseBing }], hosts: ['www.bing.com'] },
  duckduckgo: { name: 'DuckDuckGo', attempts: [
    { url: q => `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, parse: parseDuckDuckGoLite },
    { url: q => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, parse: parseDuckDuckGo },
  ], hosts: ['lite.duckduckgo.com', 'html.duckduckgo.com', 'duckduckgo.com'] },
  mojeek: { name: 'Mojeek', attempts: [{ url: q => `https://www.mojeek.com/search?q=${encodeURIComponent(q)}`, parse: parseMojeek }], hosts: ['www.mojeek.com'] },
};

// Follow only a small number of HTTPS redirects within the provider's allowlist.
async function fetchProvider(url, hosts, fetcher, signal) {
  for (let redirects = 0; redirects <= 2; redirects++) {
    const response = await fetcher(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JSKDorkEngine/1.0)', 'Accept': 'text/html, application/rss+xml, application/xml;q=0.9,*/*;q=0.8' }, signal, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get('location');
      if (!location || redirects === 2) throw new Error('Redirect unavailable');
      const next = new URL(location, url);
      if (next.protocol !== 'https:' || !hosts.includes(next.hostname) || (next.port && next.port !== '443')) throw new Error('Unsafe redirect');
      url = next.href;
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }
}

// Ranking uses only ordinary query words; never reinterpret dork operators or quoted phrases.
const stopWords = new Set(['a','an','and','are','as','at','be','by','for','from','how','in','is','it','of','on','or','the','to','with','free']);
export function rankResults(query, results) {
  if (/[":()]/u.test(query) || /(?:^|\s)[+-]/u.test(query) || /\b(?:OR|AND|NOT)\b/.test(query)) return { results, lowRelevanceCount: 0 };
  const words = [...new Set((query.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(word => !stopWords.has(word)))];
  if (words.length < 2) return { results, lowRelevanceCount: 0 };
  const ranked = results.map((result, index) => {
    const text = `${result.title} ${result.snippet} ${result.url}`.toLocaleLowerCase();
    const matched = words.filter(word => text.includes(word)).length;
    return { result: { ...result, lowRelevance: matched < 2 }, matched, index };
  });
  ranked.sort((a, b) => b.matched - a.matched || a.index - b.index);
  return { results: ranked.map(item => item.result), lowRelevanceCount: ranked.filter(item => item.result.lowRelevance).length };
}
export async function metaSearch(query, selected = Object.keys(providers), fetcher = fetch) {
  const names = [...new Set(selected)].filter(name => Object.hasOwn(providers, name));
  const responses = await Promise.all(names.map(async key => {
    const provider = providers[key]; let hadResponse = false;
    for (const attempt of provider.attempts) {
      try {
        const body = await fetchProvider(attempt.url(query), provider.hosts, fetcher, AbortSignal.timeout(provider.attempts.length > 1 ? 4000 : 8000));
        hadResponse = true;
        const results = attempt.parse(body).slice(0, 20);
        if (results.length) return { key, name: provider.name, status: 'ok', count: results.length, results };
      } catch { /* Try the next endpoint if available. */ }
    }
    return { key, name: provider.name, status: hadResponse ? 'empty' : 'error', count: 0, message: hadResponse ? 'No results or blocked' : 'Unavailable or blocked', results: [] };
  }));
  const seen = new Map();
  for (const response of responses) for (const result of response.results) {
    const canonical = result.url.replace(/\/$/, '');
    if (seen.has(canonical)) {
      const existing = seen.get(canonical);
      if (!existing.sources.includes(result.source)) existing.sources.push(result.source);
    } else seen.set(canonical, { ...result, sources: [result.source] });
  }
  return { ...rankResults(query, [...seen.values()]), engines: responses.map(({ results, ...rest }) => rest) };
}
