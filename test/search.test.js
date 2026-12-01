import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBing, parseDuckDuckGo, parseMojeek, metaSearch } from '../server/search.js';

test('parses Bing RSS and ignores unsafe URLs', () => {
 const results = parseBing('<rss><channel><item><title>Example</title><link>https://example.com/</link><description>Hello</description></item><item><title>Unsafe</title><link>javascript:alert(1)</link></item></channel></rss>');
 assert.equal(results.length, 1); assert.equal(results[0].title, 'Example');
});
test('unwraps DuckDuckGo result URLs', () => {
 const results = parseDuckDuckGo('<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpage">Result</a><div class="result__snippet">Snippet</div></div>');
 assert.equal(results[0].url, 'https://example.com/page'); assert.equal(results[0].snippet, 'Snippet');
});
test('parses Mojeek results', () => {
 const results = parseMojeek('<ul class="results-standard"><li><a class="title" href="https://example.com">Page</a><p class="s">Description</p></li></ul>');
 assert.equal(results[0].title, 'Page');
});
test('aggregates and deduplicates results and reports errors', async () => {
 const fetcher = async url => { if(url.includes('bing.com')) return {ok:true,text:async()=>'<rss><item><title>Example</title><link>https://example.com/</link></item></rss>'}; if(url.includes('duckduckgo')) return {ok:true,text:async()=>'<div class="result"><a class="result__a" href="https://example.com/">Example</a></div>'}; throw new Error('offline'); };
 const data = await metaSearch('test', undefined, fetcher);
 assert.equal(data.results.length, 1); assert.deepEqual(data.results[0].sources, ['Bing','DuckDuckGo']); assert.equal(data.engines[2].status, 'error');
});

test('ignores missing URLs and only unwraps DuckDuckGo redirects', () => {
 const results = parseDuckDuckGo('<div class="result"><a class="result__a">No URL</a></div><div class="result"><a class="result__a" href="https://example.com/?uddg=https%3A%2F%2Fother.com">Actual URL</a></div>');
 assert.equal(results.length, 1);
 assert.match(results[0].url, /^https:\/\/example\.com\//);
});
test('ignores inherited provider names', async () => {
 const data = await metaSearch('test', ['__proto__', 'constructor']);
 assert.deepEqual(data.engines, []);
});
