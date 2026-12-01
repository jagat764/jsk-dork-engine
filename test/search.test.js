import test from 'node:test';
import assert from 'node:assert/strict';
import { metaSearch } from '../server/search.js';

test('ignores inherited provider names', async () => {
 const data = await metaSearch('test', ['__proto__', 'constructor']);
 assert.deepEqual(data.engines, []);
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
test('parses paginated Bing HTML and unwraps encoded links', async () => {
 const { parseBingHtml } = await import('../server/search.js');
 const encoded = 'a1'+Buffer.from('https://example.com/page').toString('base64url');
 const html = `<ol><li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=${encoded}">A result</a></h2><div class="b_caption"><p>Some text</p></div></li><li class="b_algo"><h2><a href="https://example.org/">Direct link</a></h2></li><li class="b_algo"><h2><a href="javascript:alert(1)">Bad</a></h2></li></ol>`;
 const results=parseBingHtml(html); assert.equal(results.length,2); assert.equal(results[0].url,'https://example.com/page'); assert.equal(results[0].snippet,'Some text');
});
test('incompatible dorks do not silently become unrelated searches', async () => {
 const calls=[]; const fetcher=async url=>{calls.push(url);throw new Error('unexpected');};
 let result=await metaSearch('site:example.com filetype:pdf',['github'],fetcher);
 assert.equal(calls.length,0); assert.deepEqual(result.engines.map(x=>x.status),['unsupported']);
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

test('Bing redirects preserve the complete query and requested page', async () => {
 const calls=[];
 const fetcher=async url=>{calls.push(new URL(url));return calls.length===1 ? {status:302,headers:new Headers({location:'/search?q=python&rdr=1'})} : {ok:true,status:200,text:async()=>'<li class="b_algo"><h2><a href="https://github.com/a/b">Result</a></h2></li>'};};
 const data=await metaSearch('site:github.com python',['bing'],fetcher,3);
 assert.equal(data.results.length,1); assert.equal(calls[1].searchParams.get('q'),'site:github.com python'); assert.equal(calls[1].searchParams.get('first'),'21');
});
test('removed providers are not searched', async () => {
 let count=0; const data=await metaSearch('python',['duckduckgo','mojeek','wiby'],async()=>{count++;});
 assert.equal(count,0); assert.deepEqual(data.engines,[]);
});
test('Bing reports blocks and timeouts without inventing results', async () => {
 const blocked=await metaSearch('python',['bing'],async()=>({ok:false,status:403})); assert.equal(blocked.engines[0].status,'blocked');
 const timeout=await metaSearch('python',['bing'],async()=>{throw Object.assign(new Error(),{name:'TimeoutError'});}); assert.equal(timeout.engines[0].status,'timeout');
});

test('Bing retries a plain keyword query with all words when its first results lack close matches', async () => {
 const calls=[];
 const fetcher=async url=>{const q=new URL(url).searchParams.get('q'); calls.push(q);
  return {ok:true,status:200,text:async()=>q==='Turnstile solver free'
   ? '<li class="b_algo"><h2><a href="https://band.example/">Turnstile band</a></h2><p>music</p></li>'
   : '<li class="b_algo"><h2><a href="https://example.com/solver">Free Turnstile solver</a></h2><p>Tool</p></li>'};
 };
 const data=await metaSearch('Turnstile solver free',['bing'],fetcher);
 assert.deepEqual(calls,['Turnstile solver free','free Turnstile solver']);
 assert.equal(data.results[0].url,'https://example.com/solver');
 assert.equal(data.results[0].lowRelevance,false);
 assert.match(data.engines[0].message,/retried as: free Turnstile solver/);
});
test('Bing does not retry reordered phrases, operators, or already relevant results', async () => {
 const {alternateKeywordOrder}=await import('../server/search.js');
 for(const query of ['"Turnstile solver" free', 'site:example.com turnstile solver', 'turnstile OR solver free', '-turnstile solver free', 'free turnstile-solver', 'test', 'one two']) assert.equal(alternateKeywordOrder(query),null);
 const calls=[]; const fetcher=async url=>{calls.push(url); return {ok:true,status:200,text:async()=>'<li class="b_algo"><h2><a href="https://example.com">Free Turnstile solver</a></h2></li>'};};
 const data=await metaSearch('Turnstile solver free',['bing'],fetcher); assert.equal(calls.length,1); assert.equal(data.engines[0].message,undefined);
});
test('failed or unrelated alternate does not replace the original Bing response', async () => {
 for (const mode of ['failed','irrelevant']) {
  let calls=0; const fetcher=async()=>{calls++; if(calls>1 && mode==='failed') return {ok:false,status:403}; return {ok:true,status:200,text:async()=>'<li class="b_algo"><h2><a href="https://band.example">Turnstile band</a></h2></li>'};};
  const data=await metaSearch('Turnstile solver free',['bing'],fetcher);
  assert.equal(calls,2); assert.equal(data.results[0].url,'https://band.example/'); assert.equal(data.results[0].lowRelevance,true); assert.match(data.engines[0].message,/No close/);
 }
});
test('keyword retry retains requested page offset', async () => {
 const calls=[]; const fetcher=async url=>{const u=new URL(url); calls.push(u); return {ok:true,status:200,text:async()=>calls.length===1?'<li class="b_algo"><h2><a href="https://band.example">Turnstile band</a></h2></li>':'<li class="b_algo"><h2><a href="https://example.com">Free Turnstile solver</a></h2></li>'};};
 const data=await metaSearch('Turnstile solver free',['bing'],fetcher,2);
 assert.deepEqual(calls.map(x=>x.searchParams.get('first')),['11','11']); assert.match(data.engines[0].message,/retried as/);
});
