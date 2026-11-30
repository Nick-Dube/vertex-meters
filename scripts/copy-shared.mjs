// Keeps the app's copy of the shared logic identical to the hub's (units, validation, periods, flags, photo).
// Usage: npm run shared -- ../path/to/Vertex-Quality-Hub
import fs from 'node:fs';
import path from 'node:path';
const hub = process.argv[2] || '../Vertex-Quality-Hub';
const src = path.join(hub, 'lib/meters/shared');
for (const f of ['units.js', 'validation.js', 'periods.js', 'flags.js', 'photo.js']) {
  fs.copyFileSync(path.join(src, f), path.join('src/shared', f));
  console.log('copied', f);
}
