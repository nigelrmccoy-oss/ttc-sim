#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { overpass } from './lib-overpass.mjs';
import { toLocal } from './lib-geo.mjs';

const BBOX = [43.58, -79.64, 43.86, -79.11];
const RAW_DIR = join('scripts', 'raw', 'infra');
const OUTPUT_FILE = join('public', 'data', 'network', 'infra.json');

async function main() {
  try {
    await mkdir(RAW_DIR, { recursive: true });
    const data = await fetchInfra();
    // Ensure output directory exists
    const outputDir = join('public', 'data', 'network');
    await mkdir(outputDir, { recursive: true });
    await writeFile(OUTPUT_FILE, JSON.stringify(data, null, 2));
    console.log(`Wrote ${OUTPUT_FILE}`);
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(typeof err.code === 'number' ? err.code : 1);
  }
}

async function fetchInfra() {
  const results = {
    ways: [],
    nodes: [],
    platforms: [],
    substations: [],
    status: 'ok',
    basis: 'OpenStreetMap contributors, ODbL 1.0'
  };

  try {
    // Fetch rail ways
    const waysQuery = `
      [out:json][timeout:25];
      (
        way[railway~"subway|tram|light_rail"](${BBOX.join(',')});
        way[railway~"subway|tram|light_rail"][tunnel](${BBOX.join(',')});
        way[railway~"subway|tram|light_rail"][bridge](${BBOX.join(',')});
      );
      out tags;
    `;
    const waysResult = await fetchAndCache('ways', waysQuery);
    results.ways = processWays(waysResult.json.elements);

    // Fetch rail nodes
    const nodesQuery = `
      [out:json][timeout:25];
      (
        node[railway~"signal|switch|railway_crossing|tram_crossing|tram_level_crossing|station|stop|tram_stop|subway_entrance"](${BBOX.join(',')});
        way[railway~"tram|light_rail"](${BBOX.join(',')});
        node(around:25)(way);
      );
      out tags;
    `;
    const nodesResult = await fetchAndCache('nodes', nodesQuery);
    results.nodes = processNodes(nodesResult.json.elements);

    // Fetch platforms and yards
    const platformsQuery = `
      [out:json][timeout:25];
      (
        way[railway=platform](${BBOX.join(',')});
        area[landuse=railway][operator~"Toronto Transit|TTC"](${BBOX.join(',')});
        node[railway=platform](${BBOX.join(',')});
      );
      out tags;
    `;
    const platformsResult = await fetchAndCache('platforms', platformsQuery);
    results.platforms = processPlatforms(platformsResult.json.elements);

    // Fetch substations
    const substationsQuery = `
      [out:json][timeout:25];
      node[power=substation][operator~"Toronto Transit|TTC"](${BBOX.join(',')});
      out tags;
    `;
    const substationsResult = await fetchAndCache('substations', substationsQuery);
    results.substations = processSubstations(substationsResult.json.elements);

  } catch (err) {
    console.error('Network fetch failed:', err.message);
    // Return empty data but mark as no-data so offline builds can continue
    return {
      ...results,
      status: 'no-data',
      ways: [],
      nodes: [],
      platforms: [],
      substations: []
    };
  }

  return results;
}

async function fetchAndCache(name, query) {
  const cacheFile = join(RAW_DIR, `${name}.json`);
  try {
    const cached = await readFile(cacheFile, 'utf8');
    return JSON.parse(cached);
  } catch {
    // No cache, fetch fresh
    const result = await overpass(query, { timeoutMs: 300_000 });
    await writeFile(cacheFile, JSON.stringify(result, null, 2));
    return result;
  }
}

function processWays(elements) {
  return elements.filter(el => el.type === 'way').map(way => ({
    id: way.id,
    tags: filterTags(way.tags),
    geometry: way.nodes.map(nodeId => toLocal(...nodeId.lat, nodeId.lon))
  }));
}

function processNodes(elements) {
  return elements.filter(el => el.type === 'node').map(node => ({
    id: node.id,
    lat: node.lat,
    lon: node.lon,
    tags: filterTags(node.tags)
  }));
}

function processPlatforms(elements) {
  return elements.map(el => ({
    id: el.id,
    type: el.type,
    tags: filterTags(el.tags),
    geometry: el.type === 'way' ? el.nodes.map(nodeId => toLocal(...nodeId.lat, nodeId.lon)) : null
  }));
}

function processSubstations(elements) {
  return elements.map(node => ({
    id: node.id,
    lat: node.lat,
    lon: node.lon,
    tags: filterTags(node.tags)
  }));
}

function filterTags(tags) {
  if (!tags) return {};
  const keep = new Set([
    'tunnel', 'bridge', 'layer', 'service', 'name',
    'electrified', 'gauge', 'railway', 'operator',
    'power', 'highway', 'railway:signal:*'
  ]);
  return Object.fromEntries(
    Object.entries(tags).filter(([k]) => keep.has(k))
  );
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
