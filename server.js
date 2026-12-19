import path from 'node:path';
import { createApp } from './src/app.js';
import { VERSION } from './src/http.js';

const port = Number(process.env.PORT) || 3000;
const dataDir = path.resolve(process.env.DATA_DIR || './data');

let app;
try {
  app = createApp({ dataDir });
} catch (error) {
  // The usual causes: the data folder is locked by another Dukkan process, or the database is damaged.
  console.error(`[startup] ${error.message}`);
  process.exit(1);
}
const actual = await app.start(port);
console.log(`Dukkan ${VERSION} is running on http://localhost:${actual}  (data: ${dataDir}, storage: ${app.store.kind})`);

let stopping = false;
async function shutdown(reason, code = 0) {
  if (stopping) return;
  stopping = true;
  console.log(`[${reason}] saving and shutting down...`);
  const guard = setTimeout(() => process.exit(1), 10_000); // never hang a restart
  guard.unref();
  try { await app.stop(); } catch (error) { console.error('[shutdown]', error.message); code = 1; }
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => shutdown(sig));
process.on('unhandledRejection', (error) => console.error('[unhandledRejection]', error));
// State is saved before exiting so the supervisor (Docker, systemd) restarts into a clean state.
process.on('uncaughtException', (error) => { console.error('[uncaughtException]', error); shutdown('uncaughtException', 1); });
