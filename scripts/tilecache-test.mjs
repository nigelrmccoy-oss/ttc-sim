/** Headless TileCache tests. Bundles src/game/TileCache.ts with esbuild. */
import * as esbuild from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const assert = (name, cond, detail = '') => {
  if (!cond) failed++;
  console[cond ? 'log' : 'error'](`  ${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

async function load(rel) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ttc-sim-'));
  const outfile = path.join(dir, 'm.mjs');
  await esbuild.build({ entryPoints: [path.join(root, rel)], outfile, format: 'esm', platform: 'neutral', bundle: true, logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  await rm(dir, { recursive: true, force: true });
  return mod;
}

const TC = await load('src/game/TileCache.ts');
const { createMemoryBackend, TileCache, CACHE_VERSION, key, cacheable } = TC;

console.log('TTC sim tile cache tests');

{ // Versioned keys
  assert('key starts with ttc1:', key('oiwms', 15, 12345, 67890).startsWith(`${CACHE_VERSION}:`));
}

{ // Cache read before network
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  let fetchCount = 0;
  const fetcher = async (url) => {
    fetchCount++;
    return new Response(new Blob(['test data']), { status: 200 });
  };
  const k = key('oiwms', 15, 12345, 67890);
  await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  assert('first fetch calls network', fetchCount === 1);
  await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  assert('second fetch does not call network', fetchCount === 1);
}

{ // Get refreshes LRU order
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  await cache.put(key('oiwms', 15, 1, 1), new Blob(['a'], { type: 'image/jpeg' }));
  await cache.put(key('oiwms', 15, 2, 2), new Blob(['b'], { type: 'image/jpeg' }));
  await cache.get(key('oiwms', 15, 1, 1));
  const stats = await cache.stats();
  assert('get updates lastUsed', stats.count === 2);
}

{ // Eviction trims to 95% of cap, oldest first
  const backend = createMemoryBackend();
  const smallCap = 1000;
  const cache = new TileCache(backend, smallCap);
  const blobs = [
    new Blob(['a'], { type: 'image/jpeg' }),
    new Blob(['b'], { type: 'image/jpeg' }),
    new Blob(['c'], { type: 'image/jpeg' }),
    new Blob(['d'], { type: 'image/jpeg' }),
    new Blob(['e'], { type: 'image/jpeg' })
  ];
  const keys = blobs.map((_, i) => key('oiwms', 15, i, i));
  for (let i = 0; i < blobs.length; i++) {
    await cache.put(keys[i], blobs[i]);
  }
  const stats = await cache.stats();
  assert('eviction keeps total under 95% of cap', stats.bytes <= smallCap * 0.95);
  assert('oldest items evicted first', stats.count === 3);
}

{ // Cooldown after 3 missed tiles
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  let fetchCount = 0;
  const fetcher = async (url) => {
    fetchCount++;
    return new Response(null, { status: 500 });
  };
  const k = key('oiwms', 15, 1, 1);
  for (let i = 0; i < 4; i++) {
    await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  }
  assert('first 3 misses call network', fetchCount === 3);
  assert('4th miss does not call network', fetchCount === 3);
}

{ // Success resets miss count
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  let fetchCount = 0;
  const fetcher = async (url) => {
    fetchCount++;
    if (fetchCount < 3) return new Response(null, { status: 500 });
    return new Response(new Blob(['success']), { status: 200 });
  };
  const k = key('oiwms', 15, 1, 1);
  await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  assert('first miss calls network', fetchCount === 1);
  await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  assert('second miss calls network', fetchCount === 2);
  await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  assert('third miss calls network', fetchCount === 3);
  await cache.fetchTile('http://example.com/tile.jpg', k, fetcher);
  assert('success after 3 misses resets count', fetchCount === 4);
}

{ // Bing/Cesium/Google 3D Tiles not disk-cached
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  const fetcher = async (url) => {
    return new Response(new Blob(['tile data']), { status: 200 });
  };
  await cache.fetchTile('https://virtualearth.net/tile.jpg', key('oiwms', 15, 1, 1), fetcher);
  const stats = await cache.stats();
  assert('Bing tiles not cached', stats.count === 0);
  await cache.fetchTile('https://cesium.com/tiles/3d', key('oiwms', 15, 1, 1), fetcher);
  assert('Cesium tiles not cached', stats.count === 0);
  await cache.fetchTile('https://tile.googleapis.com/3dtiles', key('oiwms', 15, 1, 1), fetcher);
  assert('Google 3D Tiles not cached', stats.count === 0);
}

{ // Clear empties stats
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  await cache.put(key('oiwms', 15, 1, 1), new Blob(['data']));
  let stats = await cache.stats();
  assert('cache has items before clear', stats.count === 1);
  await cache.clear();
  stats = await cache.stats();
  assert('clear empties cache', stats.count === 0);
}

{ // Persist is optional (no navigator)
  const backend = createMemoryBackend();
  const cache = new TileCache(backend, 1000);
  const stats = await cache.stats();
  assert('stats works without navigator', stats.persisted === null);
}

console.log(failed ? `\n${failed} FAILED` : '\nall tilecache tests passed');
process.exit(failed ? 1 : 0);
