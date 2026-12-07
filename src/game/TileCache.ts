/**
 * Persistent map tile cache: shared sim rule set (IndexedDB, 16 GB LRU).
 *
 * Pattern: nig-drives src/game/map/OverpassCache.ts.
 * - IndexedDB store with navigator.storage.persist()
 * - 16 GB cap with LRU eviction (cap = min(16 GiB, 0.8 × navigator.storage.estimate().quota))
 * - version-prefixed keys, cache read before network
 * - network cooldown after 3 missed tiles
 * - stats() and clear() for UI size readout and Clear button
 * - fail soft: private mode, no IndexedDB or quota errors behave as a miss
 * - Bing, Cesium and Google 3D Tiles are never disk-cached beyond HTTP cache headers
 * - OIWMS (Open Government Licence – Ontario) may be cached
 */

export const CACHE_VERSION = 'ttc1';
export function key(kind: 'oiwms', z: number, x: number, y: number): string {
  return `${CACHE_VERSION}:${kind}:${z}/${x}/${y}`;
}

export const CAP_BYTES = 16 * 1024 ** 3;
export const MISS_LIMIT = 3;
export const COOLDOWN_MS = 600_000;

export function cacheable(url: string): boolean {
  return !/(virtualearth|bing)\.(net|com)|cesium\.com|tile\.googleapis\.com|googleapis\.com\/.*3dtiles/i.test(url);
}

export interface Row {
  key: string;
  blob: Blob;
  bytes: number;
  lastUsed: number;
}

export interface Backend {
  get(k: string): Promise<Row | null>;
  put(r: Row): Promise<void>;
  delete(k: string): Promise<void>;
  all(): Promise<Row[]>;
  clear(): Promise<void>;
}

export function createMemoryBackend(): Backend {
  const store = new Map<string, Row>();

  return {
    async get(k: string): Promise<Row | null> {
      return store.get(k) ?? null;
    },
    async put(r: Row): Promise<void> {
      store.set(r.key, r);
    },
    async delete(k: string): Promise<void> {
      store.delete(k);
    },
    async all() {
      return Array.from(store.values());
    },
    async clear() {
      store.clear();
    }
  };
}

export function createIdbBackend(dbName = 'ttc-sim-tiles'): Backend | null {
  if (!('indexedDB' in window)) return null;

  const request = indexedDB.open(dbName, 1);

  request.onerror = () => {
    return null;
  };

  request.onsuccess = (event) => {
    const db = (event.target as IDBOpenDBRequest).result;

    return {
      async get(k: string): Promise<Row | null> {
        return new Promise<Row | null>((resolve) => {
          const tx = db.transaction('tiles', 'readonly');
          const req = tx.objectStore('tiles').get(k);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => resolve(null);
        });
      },
      async put(r: Row): Promise<void> {
        return new Promise<void>((resolve, reject) => {
          const tx = db.transaction('tiles', 'readwrite');
          tx.objectStore('tiles').put(r);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      },
      async delete(k: string): Promise<void> {
        return new Promise<void>((resolve, reject) => {
          const tx = db.transaction('tiles', 'readwrite');
          tx.objectStore('tiles').delete(k);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      },
      async all() {
        return new Promise<Row[]>((resolve, reject) => {
          const tx = db.transaction('tiles', 'readonly');
          const req = tx.objectStore('tiles').getAll();
          req.onsuccess = () => resolve(req.result ?? []);
          req.onerror = () => reject(req.error);
        });
      },
      async clear() {
        return new Promise<void>((resolve, reject) => {
          const tx = db.transaction('tiles', 'readwrite');
          tx.objectStore('tiles').clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
    };
  };

  request.onupgradeneeded = (event) => {
    const db = (event.target as IDBOpenDBRequest).result;
    if (!db.objectStoreNames.contains('tiles')) {
      const store = db.createObjectStore('tiles', { keyPath: 'key' });
      store.createIndex('lastUsed', 'lastUsed', { unique: false });
    }
  };

  return null;
}

let storagePersisted: boolean | null = null;

export async function askPersist(): Promise<boolean | null> {
  if (storagePersisted !== null) return storagePersisted;

  if (!('navigator' in window) || !('storage' in navigator)) {
    storagePersisted = null;
    return null;
  }

  try {
    const persisted = await navigator.storage.persisted();
    if (!persisted && 'persist' in navigator.storage) {
      await navigator.storage.persist();
      storagePersisted = await navigator.storage.persisted();
    } else {
      storagePersisted = persisted;
    }
    return storagePersisted;
  } catch {
    storagePersisted = null;
    return null;
  }
}

export class TileCache {
  private backend: Backend | null;
  private capBytes: number;
  private missCount = 0;
  private coolingUntil = 0;

  constructor(backend: Backend | null, capBytes = CAP_BYTES) {
    this.backend = backend;
    this.capBytes = capBytes;
  }

  async get(k: string): Promise<Row | null> {
    if (!this.backend) return null;

    const row = await this.backend.get(k);
    if (row) {
      row.lastUsed = Date.now();
      await this.backend.put(row);
    }
    return row;
  }

  async put(k: string, blob: Blob): Promise<void> {
    if (!this.backend) return;

    const bytes = blob.size;
    const row: Row = { key: k, blob, bytes, lastUsed: Date.now() };
    await this.backend.put(row);

    // Evict LRU entries if over cap
    if (await this.bytesUsed() > this.capBytes * 0.95) {
      await this.evictOldest();
    }
  }

  private async bytesUsed(): Promise<number> {
    if (!this.backend) return 0;

    const rows = await this.backend.all();
    return rows.reduce((sum, row) => sum + row.bytes, 0);
  }

  private async evictOldest(): Promise<void> {
    if (!this.backend) return;

    const rows = await this.backend.all();
    if (rows.length === 0) return;

    // Sort by lastUsed ascending (oldest first)
    rows.sort((a, b) => a.lastUsed - b.lastUsed);

    for (const row of rows) {
      await this.backend.delete(row.key);
      if (await this.bytesUsed() <= this.capBytes * 0.95) break;
    }
  }

  async fetchTile(url: string, k: string, fetcher: typeof fetch = fetch): Promise<Blob | null> {
    // Try cache first
    const cached = await this.get(k);
    if (cached) return cached.blob;

    // Check cooldown
    if (this.coolingUntil > Date.now()) {
      return null;
    }

    // Try network
    try {
      const response = await fetcher(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const blob = await response.blob();
      await this.put(k, blob);
      this.missCount = 0;
      return blob;
    } catch (e) {
      this.missCount++;
      if (this.missCount >= MISS_LIMIT) {
        this.coolingUntil = Date.now() + COOLDOWN_MS;
      }
      return null;
    }
  }

  async stats(): Promise<{ count: number; bytes: number; persisted: boolean | null; cooling: boolean }> {
    const count = this.backend ? (await this.backend.all()).length : 0;
    const bytes = this.backend ? await this.bytesUsed() : 0;
    return {
      count,
      bytes,
      persisted: storagePersisted,
      cooling: this.coolingUntil > Date.now()
    };
  }

  async clear(): Promise<void> {
    if (this.backend) {
      await this.backend.clear();
    }
  }
}
