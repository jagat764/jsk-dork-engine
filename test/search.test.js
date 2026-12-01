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

test('DuckDuckGo Lite parses result rows and associates their snippets', async () => {
 const { parseDuckDuckGoLite } = await import('../server/search.js');
 const results = parseDuckDuckGoLite(`<table><tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fone">First</a></td></tr>
 <tr><td class="result-snippet">First <b>snippet</b></td></tr><tr><td><a class="result-link" href="https://example.com/two">Second</a></td></tr>
 <tr><td>no snippet</td></tr></table>`);
 assert.equal(results.length, 2); assert.equal(results[0].url, 'https://example.com/one'); assert.equal(results[0].snippet, 'First snippet'); assert.equal(results[1].snippet, '');
});
test('uses Lite fallback and preserves the original query', async () => {
 const calls = [];
 const fetcher = async url => { calls.push(url); if (url.includes('lite.')) return {ok:false,status:403}; return {ok:true,status:200,text:async()=>'<div class="result"><a class="result__a" href="https://example.com/">Match</a></div>'}; };
 const data = await metaSearch('free Turnstile solver', ['duckduckgo'], fetcher);
 assert.equal(calls.length, 2); assert.equal(new URL(calls[0]).searchParams.get('q'), 'free Turnstile solver'); assert.equal(new URL(calls[1]).searchParams.get('q'), 'free Turnstile solver'); assert.equal(data.engines[0].status,'ok');
});
test('ranker puts matching results before unrelated results and preserves dork queries', async () => {
 const { rankResults } = await import('../server/search.js');
 const input = [{title:'Free games',url:'https://example.com',snippet:'Free games'}, {title:'Turnstile solver',url:'https://example.org',snippet:'Find a solution'}];
 const ranked = rankResults('free Turnstile solver', input);
 assert.equal(ranked.results[0].title, 'Turnstile solver'); assert.equal(ranked.lowRelevanceCount, 1); assert.equal(ranked.results[1].lowRelevance, true);
 for (const query of ['site:example.com turnstile solver','"turnstile solver"','turnstile OR solver','-games turnstile solver','turnstile']) assert.deepEqual(rankResults(query,input),{results:input,lowRelevanceCount:0});
});
test('allows only provider-host redirects', async () => {
 const calls = [];
 const fetcher = async url => { calls.push(url); return { status:302, headers:new Headers({location:'https://evil.example/'}) }; };
 const data = await metaSearch('test', ['bing'], fetcher);
 assert.equal(calls.length,1); assert.equal(data.engines[0].status,'error');
});
test('follows a safe provider redirect without losing the query', async () => {
 const calls=[];
 const fetcher=async url=>{calls.push(url); return calls.length === 1 ? {status:302,headers:new Headers({location:'https://duckduckgo.com/lite/?q=hello'})} : {ok:true,status:200,text:async()=>'<table><tr><td><a class="result-link" href="https://example.com">Result</a></td></tr></table>'};};
 const data=await metaSearch('hello',['duckduckgo'],fetcher);
 assert.equal(calls.length,2); assert.equal(data.results[0].title,'Result');
});

test('reports provider verification and HTTP blocks distinctly', async () => {
 const fetcher = async url => url.includes('duckduckgo')
   ? {ok:true,status:200,text:async()=>'<html><title>Verification required</title><div>CAPTCHA challenge</div></html>'}
   : {ok:false,status:429};
 const data = await metaSearch('python list', ['duckduckgo','mojeek'], fetcher);
 assert.equal(data.engines[0].status, 'blocked'); assert.equal(data.engines[1].status, 'blocked'); assert.equal(data.engines[1].statusCode, 429);
});
test('successful fallback overrides an earlier block', async () => {
 const fetcher = async url => url.includes('lite.') ? {ok:false,status:403} : {ok:true,status:200,text:async()=>'<div class="result"><a class="result__a" href="https://example.com">Example</a></div>'};
 const data = await metaSearch('example', ['duckduckgo'], fetcher);
 assert.equal(data.engines[0].status,'ok'); assert.equal(data.results.length,1);
});
test('reports timeouts separately from an unrecognized response', async () => {
 const timed = await metaSearch('test', ['mojeek'], async () => { throw Object.assign(new Error(), {name:'TimeoutError'}); });
 assert.equal(timed.engines[0].status,'timeout');
 const empty = await metaSearch('test', ['mojeek'], async () => ({ok:true,status:200,text:async()=>'<html>No matches</html>'}));
 assert.equal(empty.engines[0].status,'empty');
});
test('legitimate results mentioning CAPTCHA are not mistaken for a challenge', async () => {
 const fetcher = async () => ({ok:true,status:200,text:async()=>'<table><tr><td><a class="result-link" href="https://example.com">CAPTCHA guide</a></td></tr></table>'});
 const data = await metaSearch('captcha', ['duckduckgo'], fetcher);
 assert.equal(data.engines[0].status,'ok');
});

test('parses paginated Bing HTML and unwraps encoded links', async () => {
 const { parseBingHtml } = await import('../server/search.js');
 const encoded = 'a1'+Buffer.from('https://example.com/page').toString('base64url');
 const html = `<ol><li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=${encoded}">A result</a></h2><div class="b_caption"><p>Some text</p></div></li><li class="b_algo"><h2><a href="https://example.org/">Direct link</a></h2></li><li class="b_algo"><h2><a href="javascript:alert(1)">Bad</a></h2></li></ol>`;
 const results=parseBingHtml(html); assert.equal(results.length,2); assert.equal(results[0].url,'https://example.com/page'); assert.equal(results[0].snippet,'Some text');
});
test('later pages use provider offsets without changing query or refetching DuckDuckGo', async () => {
 const calls = [];
 const fetcher=async url=>{ calls.push(url); return {ok:true,status:200,text:async()=>url.includes('bing.com') ? '<li class="b_algo"><h2><a href="https://example.com">Result</a></h2></li>' : '<ul class="results-standard"><li><a class="title" href="https://example.org">Mojeek</a></li></ul>'}; };
 const data=await metaSearch('site:example.com hello',['bing','duckduckgo','mojeek'],fetcher,3);
 assert.equal(calls.length,2); const bing = new URL(calls[0]); const mojeek=new URL(calls[1]);
 assert.equal(bing.searchParams.get('first'),'21'); assert.equal(bing.searchParams.get('q'),'site:example.com hello'); assert.equal(mojeek.searchParams.get('s'),'21');
 assert.equal(data.page,3); assert.equal(data.results.length,2); assert.equal(data.engines[1].status,'unsupported');
});
