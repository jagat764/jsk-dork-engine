import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/search.js';
function response() {
 return { headers: {}, code: 200, setHeader(key,value){this.headers[key]=value;}, status(code){this.code=code;return this;}, json(data){this.data=data;return this;} };
}
test('API validates method and query and prevents caching', async () => {
 for (const [req, code] of [[{method:'POST',query:{}},405],[{method:'GET',query:{}},400],[{method:'GET',query:{q:'a'.repeat(2001)}},400],[{method:'GET',query:{q:'test',engines:'fake'}},400],[{method:'GET',query:{q:'test',engines:'duckduckgo,mojeek,wiby'}},400]]) {
  const res = response(); await handler(req,res); assert.equal(res.code,code); assert.equal(res.headers['Cache-Control'],'no-store');
 }
});
test('rejects malformed pagination parameters', async () => {
 for (const page of ['0','-1','1.5','abc','1000000000', ['1','2']]) {
  const res = response(); await handler({method:'GET',query:{q:'test',page}},res); assert.equal(res.code,400);
 }
});
