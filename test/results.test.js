import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeResults, pageEngineStatuses} from '../src/search-results.js';
test('merges paginated results, retains sources, and counts only new results', () => {
 const old = [{url:'https://example.com/',sources:['Bing'],title:'Original'}];
 const fresh = [{url:'https://example.com',sources:['Mojeek'],title:'Duplicate'},{url:'https://example.org',sources:['Bing'],title:'New',lowRelevance:true}];
 const merged = mergeResults(old,fresh);
 assert.equal(merged.added,1); assert.equal(merged.lowRelevanceCount,1); assert.deepEqual(merged.results[0].sources,['Bing','Mojeek']); assert.deepEqual(old[0].sources,['Bing']);
});

test('reports per-provider repeated pages even when another source has new results', () => {
 const old=[{url:'https://example.com/',sources:['Bing']}];
 const incoming=[{url:'https://example.com',sources:['Bing']},{url:'https://github.com/a/b',sources:['GitHub repositories']}];
 const statuses=pageEngineStatuses([{name:'Bing',status:'ok',count:1},{name:'GitHub repositories',status:'ok',count:1}],old,incoming);
 assert.match(statuses[0].message,/No new links/); assert.equal(statuses[1].message,undefined);
});
