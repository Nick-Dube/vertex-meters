// Tiny IndexedDB layer. Everything the app needs offline lives here:
//   kv      - the meter bundle (register + recent history), user, last sync time
//   queue   - readings waiting to sync (and synced ones for the History screen, kept 30 days)
//   photos  - photo bytes for queued readings (ArrayBuffers; removed once uploaded, thumb kept)
const DB = 'vertex-meters';
const VERSION = 1;
let dbp;

function open() {
  dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'uuid' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const s = tx.objectStore(store);
    const req = fn(s);
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const kv = {
  get: (k) => run('kv', 'readonly', (s) => s.get(k)),
  set: (k, v) => run('kv', 'readwrite', (s) => s.put(v, k)),
  del: (k) => run('kv', 'readwrite', (s) => s.delete(k)),
};

export const queue = {
  all: async () => ((await run('queue', 'readonly', (s) => s.getAll())) || []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  put: (item) => run('queue', 'readwrite', (s) => s.put(item)),
  del: (uuid) => run('queue', 'readwrite', (s) => s.delete(uuid)),
};

export const photos = {
  get: (id) => run('photos', 'readonly', (s) => s.get(id)),
  put: (id, buf) => run('photos', 'readwrite', (s) => s.put(buf, id)),
  del: (id) => run('photos', 'readwrite', (s) => s.delete(id)),
};

export async function wipeAll() {
  const db = await open();
  await Promise.all(['kv', 'queue', 'photos'].map((n) => new Promise((res, rej) => {
    const tx = db.transaction(n, 'readwrite');
    tx.objectStore(n).clear();
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  })));
}
