import { mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { Store } from './store.ts';

const dataDir = process.env.DATA_DIR ?? 'data';
mkdirSync(dataDir, { recursive: true });

const store = new Store(`${dataDir}/tiqlit.db`);
store.deleteExpired();
setInterval(() => store.deleteExpired(), 3_600_000).unref();

const app = createApp(store);
app.use('*', serveStatic({ root: './dist' }));
app.get('*', serveStatic({ path: './dist/index.html' }));

const port = Number(process.argv[2] ?? process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`tiqlit en http://localhost:${port}`));
