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

// Status counts describe the page just fetched, not the accumulated result set.
export function pageEngineStatuses(engines, previous, incoming) {
  const seen = new Set(previous.map(result => result.url.replace(/\/$/, '')));
  return engines.map(engine => {
    if (engine.status !== 'ok' || !engine.count) return engine;
    const fromSource = incoming.filter(result => result.sources.includes(engine.name));
    if (fromSource.length && fromSource.every(result => seen.has(result.url.replace(/\/$/, '')))) {
      return { ...engine, message: [engine.message, 'No new links on this page; results may repeat'].filter(Boolean).join('. ') };
    }
    return engine;
  });
}
