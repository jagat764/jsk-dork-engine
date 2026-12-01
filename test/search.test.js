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
 const fetcher = async url => { if(url.includes('bing.com')) return {ok:true,text:async()=>'<li class="b_algo"><h2><a href="https://example.com/">Example</a></h2></li>'}; if(url.includes('duckduckgo')) return {ok:true,text:async()=>'<div class="result"><a class="result__a" href="https://example.com/">Example</a></div>'}; throw new Error('offline'); };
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
 assert.equal(ranked.results[0].title, 'Turnstile solver'); assert.equal(ranked.lowRelevanceCount, 2); assert.equal(ranked.results[1].lowRelevance, true);
 for (const query of ['site:example.com turnstile solver','"turnstile solver"','turnstile OR solver','-games turnstile solver','turnstile']) assert.deepEqual(rankResults(query,input),{results:input,lowRelevanceCount:0});
});
test('allows only provider-host redirects', async () => {
 const calls = [];
 const fetcher = async url => { calls.push(url); return { status:302, headers:new Headers({location:'https://evil.example/'}) }; };
 const data = await metaSearch('test', ['bing'], fetcher);
 assert.equal(calls.length,2); assert.equal(data.engines[0].status,'error');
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

test('Wiby parses only actual result links, not navigation', async () => {
 const {parseWiby}=await import('../server/search.js');
 const results=parseWiby('<blockquote><a class="tlink" href="https://example.com">Useful page</a><p class="url">https://example.com</p><p>Relevant text<br>description</p></blockquote><blockquote><a class="more" href="/?q=test&p=2">Find more...</a></blockquote>');
 assert.equal(results.length,1); assert.equal(results[0].source,'Wiby'); assert.match(results[0].snippet,/Relevant text/);
});
test('independent sources provide actual extra pages and encode queries', async () => {
 const calls=[];
 const fetcher=async url=>{ calls.push(new URL(url)); return {ok:true,status:200,text:async()=>url.includes('api.github.com') ? JSON.stringify({items:[{full_name:'user/project',html_url:'https://github.com/user/project',description:'a project'}]}) : '<blockquote><a class="tlink" href="https://example.org/">New page</a><p class="url">https://example.org</p><p>New text</p></blockquote>'}; };
 const result=await metaSearch('python tools',['wiby','github'],fetcher,2);
 assert.equal(calls.find(x=>x.hostname==='wiby.me').searchParams.get('p'),'2');
 assert.equal(calls.find(x=>x.hostname==='api.github.com').searchParams.get('page'),'2');
 assert.equal(calls.find(x=>x.hostname==='api.github.com').searchParams.get('per_page'),'25');
 assert.equal(calls.find(x=>x.hostname==='api.github.com').searchParams.get('q'),'python tools');
 assert.equal(result.results.length,2); assert.equal(result.engines[0].status,'ok'); assert.equal(result.engines[1].status,'ok');
});
test('incompatible dorks do not silently become unrelated searches', async () => {
 const calls=[]; const fetcher=async url=>{calls.push(url);throw new Error('unexpected');};
 let result=await metaSearch('site:example.com filetype:pdf',['wiby','github'],fetcher);
 assert.equal(calls.length,0); assert.deepEqual(result.engines.map(x=>x.status),['unsupported','unsupported']);
 result=await metaSearch('site:github.com python',['github'],async url=>({ok:true,status:200,text:async()=>JSON.stringify({items:[{full_name:'user/python',html_url:'https://github.com/user/python'}]})}));
 assert.equal(result.results.length,1);
});
test('GitHub reports rate limits honestly and enforces upstream page limit', async () => {
 const limited=await metaSearch('python',['github'],async()=>({ok:false,status:403})); assert.equal(limited.engines[0].status,'blocked');
 let calls=0; const last=await metaSearch('python',['github'],async()=>{calls++;},41); assert.equal(calls,0); assert.equal(last.engines[0].status,'empty');
});

test('quoted and excluded site operators are not reinterpreted', async () => {
 const {githubQuery} = await import('../server/search.js');
 assert.equal(githubQuery('-site:github.com python'), null);
 assert.equal(githubQuery('"site:github.com" python'), null);
 assert.equal((await metaSearch('"python tools"', ['wiby'], async()=>{throw Error('must not fetch')})).engines[0].status, 'unsupported');
});

test('ordinary results missing any significant query term are flagged', async () => {
 const {rankResults} = await import('../server/search.js');
 const ranked = rankResults('free turnstile solver', [
  {title:'turnstile solver',url:'https://example.com',snippet:'paid service'},
  {title:'free turnstile solver',url:'https://example.org',snippet:''},
 ]);
 assert.equal(ranked.results[0].url,'https://example.org');
 assert.equal(ranked.results[0].lowRelevance,false);
 assert.equal(ranked.results[1].lowRelevance,true);
});

test('Bing retries HTML while preserving query and page offset', async () => {
 const calls=[];
 const fetcher=async url=>{calls.push(new URL(url)); return calls.length === 1 ? {ok:false,status:503} : {ok:true,status:200,text:async()=>'<li class="b_algo"><h2><a href="https://example.com/">Example</a></h2></li>'};};
 const result=await metaSearch('python examples',['bing'],fetcher,2);
 assert.equal(result.engines[0].status,'ok'); assert.equal(result.results.length,1); assert.equal(calls.length,2);
 assert.deepEqual(calls.map(x=>x.searchParams.get('q')),['python examples','python examples']);
 assert.deepEqual(calls.map(x=>x.searchParams.get('first')),['11','11']);
});
test('Bing filters ignored simple site restriction but not complex queries', async () => {
 const html='<li class="b_algo"><h2><a href="https://evilgithub.com/">Wrong</a></h2></li><li class="b_algo"><h2><a href="https://docs.github.com/">Right</a></h2></li>';
 const fetcher=async()=>({ok:true,status:200,text:async()=>html});
 const res=await metaSearch('site:github.com python',['bing'],fetcher);
 assert.equal(res.results.length,1); assert.equal(res.results[0].url,'https://docs.github.com/'); assert.match(res.engines[0].message,/outside/);
 const empty=await metaSearch('site:example.com python',['bing'],fetcher);
 assert.equal(empty.results.length,0); assert.equal(empty.engines[0].status,'empty'); assert.match(empty.engines[0].message,/outside/);
 const {filterSimpleSite}=await import('../server/search.js');
 for(const query of ['(site:github.com OR site:example.com) python', '-site:example.com site:github.com python','site:*.github.com python', '"site:github.com" python']) {
   assert.equal(filterSimpleSite(query,[{url:'https://example.com'}]).removed,0);
 }
});
