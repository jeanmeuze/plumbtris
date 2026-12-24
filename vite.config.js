import { defineConfig, loadEnv } from 'vite';

// Draait de Vercel-functies uit /api ook lokaal, met DATABASE_URL uit .env.local.
const localApi = () => ({
  name: 'local-api',
  configureServer(server) {
    Object.assign(process.env, loadEnv('development', process.cwd(), ''));
    server.middlewares.use('/api', async (req, res) => {
      const name = req.url.split('?')[0].slice(1);
      if (!['game', 'scores'].includes(name)) { res.statusCode = 404; return res.end(); }
      const mod = await server.ssrLoadModule(`/api/${name}.js`);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const handler = mod[req.method];
      if (!handler) { res.statusCode = 405; return res.end(); }
      const r = await handler(new Request(`http://localhost${req.originalUrl}`, {
        method: req.method, body: chunks.length ? Buffer.concat(chunks) : undefined,
      }));
      res.statusCode = r.status;
      res.setHeader('content-type', 'application/json');
      res.end(await r.text());
    });
  },
});

export default defineConfig({ plugins: [localApi()], build: { chunkSizeWarningLimit: 900 } });
