import { metaSearch } from '../server/search.js';

// Shared by the local Express server and Vercel's Node function.
export default async function searchHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query || query.length > 2000) return res.status(400).json({ error: 'Enter a query of 1 to 2000 characters.' });
  const selected = typeof req.query.engines === 'string' ? req.query.engines.split(',') : undefined;
  if (selected && !selected.some(x => ['bing', 'duckduckgo', 'mojeek', 'wiby', 'github'].includes(x))) return res.status(400).json({ error: 'Select at least one supported engine.' });
  const rawPage = req.query.page ?? '1';
  if (typeof rawPage !== 'string' || !/^[1-9]\d{0,8}$/.test(rawPage)) return res.status(400).json({ error: 'Page must be a positive integer.' });
  const page = Number(rawPage);
  try { return res.json(await metaSearch(query, selected, fetch, page)); }
  catch { return res.status(500).json({ error: 'Search could not be completed.' }); }
}
