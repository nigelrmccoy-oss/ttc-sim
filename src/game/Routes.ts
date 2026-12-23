export type Mode = 'subway' | 'lrt' | 'streetcar' | 'bus';

export interface RouteIndexEntry {
  short: string;
  dir: number;
  mode: Mode;
}

interface LineData {
  name: string;
  direction: string;
  source: string;
  origin: { lat: number; lon: number };
  lengthM: number;
  track: string;
  stations: { name: string; osmStopNode: number; osmPlatformWay: null; chainageM: number; stopOffsetM: number; platformLengthM: number; platformStartM: null; platformEndM: null; platformSideEstimate: string }[];
}

export async function loadRouteIndex(): Promise<RouteIndexEntry[]> {
  try {
    const res = await fetch('./data/network/routes.json');
    if (!res.ok) throw new Error(`Failed to load route index: HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error(err);
    return [];
  }
}

export async function loadRoute(short: string, dir = 0): Promise<{ mode: Mode; line: LineData; stops: { name: string; chainageM: number }[]; headwayMin: number | null }> {
  const routeFile = `./data/routes/${short}.json`;
  try {
    const res = await fetch(routeFile);
    if (!res.ok) throw new Error(`Failed to load route ${short}: HTTP ${res.status}`);
    const routeData = await res.json();

    const mode: Mode = routeData.mode;
    const line: LineData = {
      name: routeData.name,
      direction: routeData.direction,
      source: routeData.source,
      origin: { lat: 43.7, lon: -79.4 },
      lengthM: routeData.lengthM,
      track: routeData.track,
      stations: routeData.stops.map((stop: { name: string; chainageM: number }) => ({
        name: stop.name,
        osmStopNode: 0,
        osmPlatformWay: null,
        chainageM: stop.chainageM,
        stopOffsetM: 0,
        platformLengthM: mode === 'subway' ? 150 : mode === 'lrt' ? 90 : mode === 'streetcar' ? 30 : 12, // ESTIMATE
        platformStartM: null,
        platformEndM: null,
        platformSideEstimate: 'right'
      }))
    };

    return {
      mode,
      line,
      stops: routeData.stops.map((stop: { name: string; chainageM: number }) => ({ name: stop.name, chainageM: stop.chainageM })),
      headwayMin: routeData.headwayMin
    };
  } catch (err) {
    console.error(err);
    throw new Error(`Failed to load route ${short}`);
  }
}
