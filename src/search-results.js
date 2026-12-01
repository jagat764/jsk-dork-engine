// Merge pages by URL while preserving attribution and the existing display order.
export function mergeResults(previous, incoming) {
  const combined = previous.map(result => ({ ...result, sources: [...result.sources] }));
  const byUrl = new Map(combined.map(result => [result.url.replace(/\/$/, ''), result]));
  let added = 0;
  for (const result of incoming) {
    const key = result.url.replace(/\/$/, '');
    const existing = byUrl.get(key);
    if (existing) {
      existing.sources = [...new Set([...existing.sources, ...result.sources])];
    } else {
      const next = { ...result, sources: [...result.sources] };
      combined.push(next); byUrl.set(key, next); added++;
    }
  }
  return { results: combined, added, lowRelevanceCount: combined.filter(result => result.lowRelevance).length };
}
