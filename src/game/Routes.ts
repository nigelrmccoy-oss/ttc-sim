export type Mode = 'subway' | 'lrt' | 'streetcar' | 'bus';

export interface RouteIndexEntry {
  short: string;
  dir: number;
  mode: Mode;
  long?: string;
}

interface LineData {
  name: string;
  direction: string;
  source: string;
  origin: { lat: number; lon: number };
  lengthM: number;
  track: [number, number][];
  stations: { name: string; osmStopNode: number; osmPlatformWay: null; chainageM: number; stopOffsetM: number; platformLengthM: number; platformStartM: null; platformEndM: null; platformSideEstimate: string }[];
}

interface BakedDirection {
  dir: number;
  headsign?: string;
  lengthM: number;
  shape: [number, number][];
  stops: { name: string; chainageM: number }[];
  headwayMin?: number | null;
}

interface BakedRoute {
  short?: string;
  long?: string;
  name?: string;
  mode: Mode;
  direction?: string;
  source?: string;
  lengthM?: number;
  track?: [number, number][];
  stops?: { name: string; chainageM: number }[];
  directions?: BakedDirection[];
  headwayMin?: number | null;
  attribution?: string;
}

const ATTRIBUTION = 'City of Toronto Open Data, "TTC Routes and Schedules" (Open Government Licence - Toronto)';

/** routes.json is { routes: [...] } (TTC 30); accept a bare array too. One menu entry per direction. */
export async function loadRouteIndex(): Promise<RouteIndexEntry[]> {
  try {
    const res = await fetch('./data/network/routes.json');
    if (!res.ok) throw new Error('Failed to load route index: HTTP ' + res.status);
    const raw = await res.json();
    const list: { short: string; mode: Mode; long?: string }[] = Array.isArray(raw) ? raw : Array.isArray(raw?.routes) ? raw.routes : [];
    const out: RouteIndexEntry[] = [];
    for (const e of list) {
      if (!e || typeof e.short !== 'string') continue;
      out.push({ short: e.short, dir: 0, mode: e.mode, long: e.long });
      out.push({ short: e.short, dir: 1, mode: e.mode, long: e.long });
    }
    return out;
  } catch (err) {
    console.error(err);
    return [];
  }
}

async function fetchJson(url: string): Promise<unknown | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  const type = res.headers.get('content-type') || '';
  // Vite serves index.html (HTTP 200) for missing files; treat that as missing.
  if (type.includes('text/html')) return null;
  try { return await res.json(); } catch { return null; }
}

export async function loadRoute(short: string, dir = 0): Promise<{ mode: Mode; line: LineData; stops: { name: string; chainageM: number }[]; headwayMin: number | null }> {
  // Baked GTFS routes live at data/network/route-<short>.json; older flat files at data/routes/<short>.json.
  const raw = ((await fetchJson('./data/network/route-' + encodeURIComponent(short) + '.json'))
    ?? (await fetchJson('./data/routes/' + encodeURIComponent(short) + '.json'))) as BakedRoute | null;
  if (!raw) throw new Error('Failed to load route ' + short + ': route file missing');

  const mode: Mode = raw.mode;
  let track: [number, number][] | undefined;
  let stops: { name: string; chainageM: number }[] | undefined;
  let lengthM: number | undefined;
  let direction = raw.direction ?? '';
  let headwayMin: number | null = raw.headwayMin ?? null;
  if (Array.isArray(raw.directions) && raw.directions.length) {
    const d = raw.directions.find((x) => Number(x.dir) === Number(dir)) ?? raw.directions[0];
    track = d.shape;
    stops = d.stops;
    lengthM = d.lengthM;
    direction = d.headsign ?? direction;
    headwayMin = d.headwayMin ?? headwayMin;
  } else {
    track = raw.track;
    stops = raw.stops;
    lengthM = raw.lengthM;
  }
  if (!Array.isArray(track) || track.length < 2) throw new Error('route ' + short + ': no track points');
  const stopList = Array.isArray(stops) ? stops : [];
  const platLen = mode === 'subway' ? 150 : mode === 'lrt' ? 90 : mode === 'streetcar' ? 30 : 12; // ESTIMATE
  const line: LineData = {
    name: raw.long ?? raw.name ?? ('Route ' + short),
    direction,
    source: raw.attribution ?? raw.source ?? ATTRIBUTION,
    origin: { lat: 43.7, lon: -79.4 },
    lengthM: lengthM ?? 0,
    track,
    stations: stopList.map((stop) => ({
      name: stop.name,
      osmStopNode: 0,
      osmPlatformWay: null,
      chainageM: stop.chainageM,
      stopOffsetM: 0,
      platformLengthM: platLen,
      platformStartM: null,
      platformEndM: null,
      platformSideEstimate: 'right',
    })),
  };
  return { mode, line, stops: stopList.map((s) => ({ name: s.name, chainageM: s.chainageM })), headwayMin };
}
