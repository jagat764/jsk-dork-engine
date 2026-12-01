import express from 'express';
import { metaSearch } from './search.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const app = express();
app.disable('x-powered-by');
app.get('/api/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query || query.length > 2000) return res.status(400).json({ error: 'Enter a query of 1 to 2000 characters.' });
  const selected = typeof req.query.engines === 'string' ? req.query.engines.split(',') : undefined;
  if (selected && !selected.some(x => ['bing', 'duckduckgo', 'mojeek'].includes(x))) return res.status(400).json({ error: 'Select at least one supported engine.' });
  try { res.json(await metaSearch(query, selected)); } catch { res.status(500).json({ error: 'Search could not be completed.' }); }
});
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('*', (req, res) => res.sendFile(path.join(root, 'dist/index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, allowedHosts: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => console.log(`JSK Dork Engine listening on ${port}`));
