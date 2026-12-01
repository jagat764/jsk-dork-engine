import * as cheerio from 'cheerio';

const cleanUrl = (value, base) => {
  try {
    if (typeof value !== 'string' || !value.trim()) return null;
    const url = new URL(value, base);
    // DuckDuckGo often wraps outgoing links in a redirect.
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
export function parseMojeek(body) {
  const $ = cheerio.load(body);
  return $('.results-standard li').map((_, el) => {
    const item = $(el); const link = item.find('a.title').first();
    return { title: link.text().trim(), url: cleanUrl(link.attr('href'), 'https://www.mojeek.com'), snippet: item.find('.s, p').first().text().trim(), source: 'Mojeek' };
  }).get().filter(x => x.title && x.url);
}
const providers = {
  bing: { name: 'Bing', url: q => `https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`, parse: parseBing },
  duckduckgo: { name: 'DuckDuckGo', url: q => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, parse: parseDuckDuckGo },
  mojeek: { name: 'Mojeek', url: q => `https://www.mojeek.com/search?q=${encodeURIComponent(q)}`, parse: parseMojeek },
};
export async function metaSearch(query, selected = Object.keys(providers), fetcher = fetch) {
  const names = [...new Set(selected)].filter(name => Object.hasOwn(providers, name));
  const responses = await Promise.all(names.map(async key => {
    const provider = providers[key];
    try {
      const response = await fetcher(provider.url(query), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JSKDorkEngine/1.0)', 'Accept': 'text/html, application/rss+xml, application/xml;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      const results = provider.parse(body).slice(0, 20);
      return { key, name: provider.name, status: results.length ? 'ok' : 'empty', count: results.length, results };
    } catch (error) { return { key, name: provider.name, status: 'error', count: 0, message: error.name === 'TimeoutError' ? 'Timed out' : 'Unavailable', results: [] }; }
  }));
  const seen = new Map();
  for (const response of responses) for (const result of response.results) {
    const canonical = result.url.replace(/\/$/, '');
    if (seen.has(canonical)) {
      const existing = seen.get(canonical);
      if (!existing.sources.includes(result.source)) existing.sources.push(result.source);
    } else seen.set(canonical, { ...result, sources: [result.source] });
  }
  return { results: [...seen.values()], engines: responses.map(({ results, ...rest }) => rest) };
}
