import os from 'node:os';
import { app, ensureInitialized } from './app.js';
import { isPostgres } from './db.js';

const PORT = Number(process.env.PORT) || 3000;

function getLanUrls(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const iface of entries || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

await ensureInitialized();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`PG Rent Manager running at http://localhost:${PORT} [${isPostgres ? 'PostgreSQL' : 'SQLite'}]`);
  const lanUrls = getLanUrls(PORT);
  if (lanUrls.length > 0) {
    console.log('Open on phones on same Wi-Fi:');
    for (const u of lanUrls) console.log(`  ${u}`);
  }
});
