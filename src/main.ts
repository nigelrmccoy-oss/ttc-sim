import './style.css';
import { Game, type GameData } from './game/Game';
import { setOrigin } from './game/geo';
import { loadTrModels } from './game/Train';
import type { LineData } from './game/Track';
import type { SubstationSite } from './game/TractionPower';

async function json<T>(url: string, required = true): Promise<T | null> {
  const res = await fetch(url);
  if (!res.ok) { if (required) throw new Error(`${url}: HTTP ${res.status}`); return null; }
  return (await res.json()) as T;
}

async function boot(): Promise<void> {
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
    json<SubstationSite[]>('./data/line1_substations.json', false).catch(() => null), // optional: no data file yet
  ]);
  const data: GameData = {
    line, profile, stations: stations?.stations ?? [],
    speed: speed?.sections ? { sections: speed.sections } : null,
    terrain: tIndex && tBin ? { index: tIndex, bin: tBin } : null,
    imagery, corridor, substations,
  };
  const game = new Game(document.getElementById('app')!, data);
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
