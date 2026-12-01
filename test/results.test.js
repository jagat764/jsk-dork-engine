import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeResults} from '../src/search-results.js';
test('merges paginated results, retains sources, and counts only new results', () => {
 const old = [{url:'https://example.com/',sources:['Bing'],title:'Original'}];
 const fresh = [{url:'https://example.com',sources:['Mojeek'],title:'Duplicate'},{url:'https://example.org',sources:['Bing'],title:'New',lowRelevance:true}];
 const merged = mergeResults(old,fresh);
 assert.equal(merged.added,1); assert.equal(merged.lowRelevanceCount,1); assert.deepEqual(merged.results[0].sources,['Bing','Mojeek']); assert.deepEqual(old[0].sources,['Bing']);
});
