import { type RouteIndexEntry } from './Routes';

/** Mode and route select menu (TTC 34). Nothing is shown until showMenu() is called. */

export const MENU_PICK_KEY = 'ttc-sim.lastPick';
export const MENU_NIGHT_KEY = 'ttc-sim.night';
export const GTFS_ATTRIBUTION = 'Route data: City of Toronto Open Data, "TTC Routes and Schedules" (Open Government Licence – Toronto)';

export interface MenuPick { short: string; dir: number }

type ModeKey = RouteIndexEntry['mode'];
const MODES: { key: ModeKey; label: string }[] = [
  { key: 'subway', label: 'Subway' },
  { key: 'lrt', label: 'LRT' },
  { key: 'streetcar', label: 'Streetcar' },
  { key: 'bus', label: 'Bus' },
];

/** Optional descriptive fields a routes.json entry may carry beyond RouteIndexEntry. */
type RichEntry = RouteIndexEntry & { long?: string; name?: string; headwayMin?: number | null };

export function readLastPick(): MenuPick | null {
  try {
    const raw = localStorage.getItem(MENU_PICK_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<MenuPick>;
    return typeof p.short === 'string' ? { short: p.short, dir: typeof p.dir === 'number' ? p.dir : 0 } : null;
  } catch {
    return null;
  }
}

export function isNightPicked(): boolean {
  try { return localStorage.getItem(MENU_NIGHT_KEY) === '1'; } catch { return false; }
}

function save(pick: MenuPick, night: boolean): void {
  try {
    localStorage.setItem(MENU_PICK_KEY, JSON.stringify(pick));
    localStorage.setItem(MENU_NIGHT_KEY, night ? '1' : '0');
  } catch { /* storage unavailable */ }
}

/**
 * Show the overlay menu. Resolves with the pick, or null if cancelled (Esc).
 * Keyboard: Up/Down move, Left/Right change mode, N toggles night, Enter picks, Esc cancels. Mouse: click.
 */
export function showMenu(index: RouteIndexEntry[]): Promise<MenuPick | null> {
  return new Promise((resolve) => {
    const last = readLastPick();
    let night = isNightPicked();
    const entries: RichEntry[] = [{ short: '1', dir: 0, mode: 'subway', long: 'Line 1 Yonge-University' }, ...index.filter((e) => !(e.short === '1' && e.dir === 0))];
    let mode: ModeKey = entries.find((e) => e.short === last?.short)?.mode ?? 'subway';
    let sel = 0;

    const root = document.createElement('div');
    root.id = 'route-menu';
    root.setAttribute('role', 'dialog');
    root.style.cssText = 'position:fixed;inset:0;z-index:5000;background:rgba(6,8,12,.88);color:#eef3f8;font:15px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;';
    const box = document.createElement('div');
    box.style.cssText = 'background:#12161c;border:1px solid #3a4450;border-radius:10px;padding:18px 22px;min-width:420px;max-width:90vw;max-height:86vh;display:flex;flex-direction:column;gap:10px;';
    root.appendChild(box);

    const done = (pick: MenuPick | null) => {
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (pick) save(pick, night);
      else { try { localStorage.setItem(MENU_NIGHT_KEY, night ? '1' : '0'); } catch { /* ignore */ } }
      resolve(pick);
    };

    const list = (): RichEntry[] => entries.filter((e) => e.mode === mode);

    const render = () => {
      box.textContent = '';
      const h = document.createElement('h2');
      h.textContent = 'Choose mode and route';
      h.style.cssText = 'margin:0;font-size:20px;';
      box.appendChild(h);
      const tabs = document.createElement('div');
      tabs.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
      for (const m of MODES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = m.label;
        b.dataset.mode = m.key;
        b.style.cssText = `padding:6px 12px;border-radius:6px;border:1px solid #4a5562;cursor:pointer;color:#eef3f8;background:${m.key === mode ? '#2d5b8a' : '#1c222a'};`;
        b.onclick = () => { mode = m.key; sel = 0; render(); };
        tabs.appendChild(b);
      }
      const nb = document.createElement('button');
      nb.type = 'button';
      nb.id = 'menu-night';
      nb.textContent = night ? 'Night: on' : 'Night: off';
      nb.style.cssText = `margin-left:auto;padding:6px 12px;border-radius:6px;border:1px solid #4a5562;cursor:pointer;color:#eef3f8;background:${night ? '#3b3470' : '#1c222a'};`;
      nb.onclick = () => { night = !night; render(); };
      tabs.appendChild(nb);
      box.appendChild(tabs);

      const ul = document.createElement('div');
      ul.style.cssText = 'overflow:auto;display:flex;flex-direction:column;gap:3px;min-height:120px;';
      const items = list();
      if (sel >= items.length) sel = Math.max(0, items.length - 1);
      if (!items.length) {
        const e = document.createElement('div');
        e.style.cssText = 'opacity:.75;padding:8px;';
        e.textContent = 'No routes of this mode are available (route data not baked).';
        ul.appendChild(e);
      }
      items.forEach((it, i) => {
        const row = document.createElement('div');
        row.className = 'menu-route';
        const isLast = last && last.short === it.short && last.dir === it.dir;
        const dirTxt = it.dir ? ` · dir ${it.dir}` : '';
        const long = it.long ?? it.name ?? '';
        const hw = typeof it.headwayMin === 'number' ? ` · every ${it.headwayMin} min` : ' · headway unknown';
        row.textContent = `${it.short}${dirTxt}${long ? '  ' + long : ''}${hw}${isLast ? '  (last)' : ''}`;
        row.style.cssText = `padding:6px 10px;border-radius:6px;cursor:pointer;background:${i === sel ? '#2d5b8a' : '#1a1f26'};`;
        row.onmouseenter = () => { if (sel !== i) { sel = i; render(); } };
        row.onclick = () => done({ short: it.short, dir: it.dir });
        ul.appendChild(row);
      });
      box.appendChild(ul);

      const foot = document.createElement('div');
      foot.style.cssText = 'font-size:12px;opacity:.8;';
      foot.textContent = '↑/↓ route · ←/→ mode · N night · Enter start · Esc cancel';
      box.appendChild(foot);
      const attr = document.createElement('div');
      attr.style.cssText = 'font-size:11px;opacity:.65;';
      attr.textContent = GTFS_ATTRIBUTION;
      box.appendChild(attr);
    };

    const onKey = (e: KeyboardEvent) => {
      const items = list();
      const mi = MODES.findIndex((m) => m.key === mode);
      if (e.code === 'ArrowDown') sel = Math.min(items.length - 1, sel + 1);
      else if (e.code === 'ArrowUp') sel = Math.max(0, sel - 1);
      else if (e.code === 'ArrowRight') { mode = MODES[(mi + 1) % MODES.length].key; sel = 0; }
      else if (e.code === 'ArrowLeft') { mode = MODES[(mi + MODES.length - 1) % MODES.length].key; sel = 0; }
      else if (e.code === 'KeyN') night = !night;
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') { const it = items[sel]; e.preventDefault(); e.stopPropagation(); if (it) done({ short: it.short, dir: it.dir }); return; }
      else if (e.code === 'Escape') { e.stopPropagation(); done(null); return; }
      else return;
      e.preventDefault();
      e.stopPropagation();
      render();
    };

    window.addEventListener('keydown', onKey, true);
    render();
    document.body.appendChild(root);
  });
}
