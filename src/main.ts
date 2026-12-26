import './style.css';
import { Game, type GameData } from './game/Game';
import { setOrigin } from './game/geo';
import { loadTrModels } from './game/Train';
import type { LineData } from './game/Track';
import type { SubstationSite } from './game/TractionPower';
import { loadRoute, loadRouteIndex } from './game/Routes';
import { showMenu, isNightPicked } from './game/Menu';

async function json<T>(url: string, required = true): Promise<T | null> {
  const res = await fetch(url);
  if (!res.ok) { if (required) throw new Error(`${url}: HTTP ${res.status}`); return null; }
  return (await res.json()) as T;
}

/** TTC 34: decide which route to boot. null or '1' = the existing Line 1 boot. */
async function chooseRoute(): Promise<{ short: string; dir: number } | null> {
  const params = new URLSearchParams(window.location.search);
  const route = params.get('route');
  if (route) return { short: route, dir: Number(params.get('dir') ?? 0) || 0 };
  if (params.get('menu') === '1') {
    const pick = await showMenu(await loadRouteIndex());
    return pick;
  }
  return null;
}

async function boot(): Promise<void> {
  const menuRequested = new URLSearchParams(window.location.search).get('menu') === '1';
  const pick = await chooseRoute();
  let routeData: GameData | null = null;
  if (pick && pick.short !== '1') {
    try {
      const r = await loadRoute(pick.short, pick.dir);
      // Routes.ts types `track` loosely; the baked route file holds [x, z] points like line1.json.
      const pts = (r.line as unknown as { track: unknown }).track;
      if (!Array.isArray(pts) || pts.length < 2) throw new Error(`route ${pick.short}: no track points`);
      const src = (r.line as unknown as { source: unknown }).source;
      const line: LineData = {
        ...r.line,
        track: pts as [number, number][],
        source: typeof src === 'string' ? { attribution: src } : ((src ?? {}) as Record<string, string>),
        stations: r.line.stations.map((st) => ({ ...st, platformSideEstimate: st.platformSideEstimate === 'left' ? 'left' as const : 'right' as const })),
      };
      setOrigin(43.7, -79.4);
      routeData = {
        line, profile: null, stations: [], speed: null,
        terrain: null, imagery: null, corridor: null, substations: null, mode: r.mode,
      };
    } catch (err) {
      console.warn(`Route ${pick.short} unavailable, starting Line 1 instead`, err);
    }
  }
  let data: GameData;
  if (routeData) {
    data = routeData;
  } else {
  const line = (await json<LineData>('./data/line1.json'))!;
  setOrigin(line.origin.lat, line.origin.lon);
  const [profile, stations, speed, tIndex, tBin, imagery, corridor, substations] = await Promise.all([
    json<GameData['profile']>('./data/line1_profile.json', false),
    json<{ stations: GameData['stations'] }>('./data/line1_stations.json', false),
    json<{ sections: { s0: number; s1: number; limitKmh: number }[] }>('./data/line1_speed.json', false),
    json<NonNullable<GameData['terrain']>['index']>('./data/terrain/index.json', false),
    fetch('./data/terrain/terrain.bin').then((r) => (r.ok ? r.arrayBuffer() : null)),
    json<GameData['imagery']>('./imagery/index.json', false).catch(() => null), // optional: baked locally, not in git
    json<GameData['corridor']>('./data/corridor.json', false),
    json<SubstationSite[] | { sites?: SubstationSite[] }>('./data/line1_substations.json', false).then((r) => (Array.isArray(r) ? r : r?.sites ?? null)).catch(() => null),
  ]);
  data = {
    line, profile, stations: stations?.stations ?? [],
    speed: speed?.sections ? { sections: speed.sections } : null,
    terrain: tIndex && tBin ? { index: tIndex, bin: tBin } : null,
    imagery, corridor, substations,
  };
  }
  const game = new Game(document.getElementById('app')!, data);
  const nightParam = new URLSearchParams(window.location.search).get('night');
  if (nightParam === '1' || (nightParam !== '0' && isNightPicked() && menuRequested)) game.setNight(true);
  const w = window as unknown as { __ttcSim: unknown; __ttcSimTeleport: (s: number) => void };
  w.__ttcSim = game.debug; // read by the smoke test
  w.__ttcSimTeleport = (s) => game.teleport(s);
  game.start();
  const models = await loadTrModels(); // optional: falls back to box cars
  if (models) game.train.setModels(models);
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f66;position:absolute;top:40%;left:20px">${String(err)}</pre>`);
});
