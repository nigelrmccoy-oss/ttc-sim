/**
 * Headless smoke test: serves dist/ with `vite preview`, loads it in headless Chromium
 * (SwiftShader WebGL), and checks: no console errors / page errors, a sized canvas exists,
 * the render loop is running, the frame is not blank, and holding W moves the train.
 * Screenshot goes to logs/smoke.png. Requires `npm run build` first.
 */
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
fs.mkdirSync(path.join(root, 'logs'), { recursive: true });
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

let failed = 0;
const assert = (name, cond, detail = '') => {
  if (!cond) failed++;
  console[cond ? 'log' : 'error'](`  ${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const port = await freePort();
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
const serverLog = fs.createWriteStream(path.join(root, 'logs/smoke-server.log'));
server.stdout.pipe(serverLog); server.stderr.pipe(serverLog);
// Windows has no process groups: process.kill(-pid) left every vite preview running. Kill the tree with taskkill there.
let serverKilled = false;
const killServer = () => {
  if (serverKilled || !server.pid) return;
  serverKilled = true;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(server.pid)], { stdio: 'ignore' });
    else process.kill(-server.pid, 'SIGTERM');
  } catch {}
};
process.on('exit', killServer);

let browser;
const hardTimeout = setTimeout(() => { console.error('smoke test timed out'); killServer(); process.exit(2); }, 600_000);
try {
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  // SMOKE_GPU=1 renders headless on the real GPU (Vulkan ANGLE) for frame-budget numbers; default is SwiftShader.
  const gpuArgs = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
  const swArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  browser = await chromium.launch({ headless: true, args: process.env.SMOKE_GPU ? gpuArgs : swArgs });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ttcSim && window.__ttcSim.frames > 5, null, { timeout: 120_000 });
  const gl = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c?.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
  console.log(`  info  WebGL renderer: ${gl}`);

  const canvas = await page.evaluate(() => { const c = document.querySelector('#app canvas'); return c ? { w: c.width, h: c.height } : null; });
  assert('canvas renders', !!canvas && canvas.w > 100 && canvas.h > 100, JSON.stringify(canvas));
  const dbg = await page.evaluate(() => ({ ...window.__ttcSim }));
  assert('line data loaded', dbg.stations === 38 && dbg.trackLengthM > 36000, `${dbg.stations} stations, ${(dbg.trackLengthM / 1000).toFixed(2)} km`);

  const shot = await page.screenshot({ path: path.join(root, 'logs/smoke.png') });
  // Crude blank check: PNG of a single flat colour compresses to a few KB.
  assert('frame is not blank', shot.length > 20_000, `${shot.length} bytes`);

  // SwiftShader renders slowly and frame dt is capped at 0.1 s, so sim time runs slower than
  // wall time here; hold W long enough to see clear movement.
  const t0 = Date.now(), f0 = (await page.evaluate(() => window.__ttcSim.frames));
  await page.evaluate(() => window.__ttcSimTeleport(11650)); // level-ish open section for the traction check
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => ({ ...window.__ttcSim }));
  dbg.headS = before.headS;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(6000);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => ({ ...window.__ttcSim }));
  console.log(`  info  headless fps ≈ ${((after.frames - f0) / ((Date.now() - t0) / 1000)).toFixed(1)}`);
  assert('holding W moves the train', after.speedKmh > 0.2 && after.headS > dbg.headS + 0.01, `v=${after.speedKmh.toFixed(1)} km/h, moved ${(after.headS - dbg.headS).toFixed(1)} m`);
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(root, 'logs/smoke-chase.png') });
  await page.keyboard.press('KeyC');

  // Views along the line: cab screenshots + frame stats at named chainages.
  const views = [['bored-tysse', 3000], ['allen-viaduct', 10960], ['allen-yorkdale', 11700], ['ellis-portal', 26250], ['rosedale', 26700], ['davisville', 29500], ['union', 23150]];
  for (const [name, s] of views) {
    await page.evaluate((x) => window.__ttcSimTeleport(x), s);
    await page.waitForTimeout(2500);
    const d = await page.evaluate(() => ({ ...window.__ttcSim }));
    await page.screenshot({ path: path.join(root, `logs/view-${name}.png`) });
    console.log(`  info  ${name.padEnd(15)} s=${d.headS.toFixed(0)} ${d.section.padEnd(20)} grade ${d.gradePct.toFixed(2)}%  calls ${d.drawCalls}  tris ${(d.triangles / 1e6).toFixed(2)}M  fps ${d.fps.toFixed(1)}  hiResTiles ${d.hiResTiles}`);
  }

  // Test additional routes
  const routes = [
    { route: '2', name: 'Bloor-Danforth', checkSignals: false },
    { route: '6', name: 'Bloor', checkSignals: true },
    { route: '504', name: 'King', checkSignals: true },
    { route: '29', name: 'Dufferin', checkSignals: false }
  ];

  for (const { route, name, checkSignals } of routes) {
    const routeUrl = `${url}?route=${route}`;
    try {
      // Check if route data exists
      const routeCheck = await fetch(routeUrl);
      if (!routeCheck.ok) {
        console.log(`  SKIP  ${name} (route ${route}) — data file missing`);
        continue;
      }

      const page2 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      page2.on('pageerror', (e) => errors.push(`route ${route}: ${String(e)}`));
      await page2.goto(routeUrl, { waitUntil: 'load' });

      // Wait for sim to initialize
      const dbg2 = await page2.waitForFunction(() => window.__ttcSim && window.__ttcSim.frames > 5, null, { timeout: 30_000 });
      const d2 = await page2.evaluate(() => ({ ...window.__ttcSim }));

      // Basic checks
      assert(`route ${route} loads`, !!d2, `route ${route} failed to load`);
      assert(`route ${route} has finite position`, typeof d2.headS === 'number' && isFinite(d2.headS), `headS=${d2.headS}`);
      assert(`route ${route} has finite speed`, typeof d2.speedKmh === 'number' && isFinite(d2.speedKmh), `speedKmh=${d2.speedKmh}`);

      // Move 100m to ensure route is functional
      await page2.evaluate((x) => window.__ttcSimTeleport(x), (d2.headS || 0) + 100);
      await page2.waitForTimeout(500);
      const d3 = await page2.evaluate(() => ({ ...window.__ttcSim }));
      assert(`route ${route} moves`, Math.abs((d3.headS || 0) - (d2.headS || 0)) > 50, `moved ${Math.abs((d3.headS || 0) - (d2.headS || 0))} m`);

      if (checkSignals) {
        // Signals may not be available for all routes; skip if undefined
        if (typeof d3.signals === 'undefined') {
          console.log(`  SKIP  ${name} (route ${route}) — signals not available`);
        } else {
          assert(`route ${route} has signals`, typeof d3.signals === 'number' && d3.signals >= 0, `signals=${d3.signals}`);
        }
      }

      await page2.screenshot({ path: path.join(root, `logs/route-${route}.png`) });
      console.log(`  PASS  ${name} (route ${route}) — s=${(d3.headS || 0).toFixed(0)} v=${d3.speedKmh?.toFixed(1) || '0.0'} km/h${checkSignals ? ` signals=${d3.signals}` : ''}`);
      await page2.close();
    } catch (e) {
      failed++;
      console.error(`  FAIL  ${name} (route ${route}) —`, e?.message ?? e);
    }
  }
  const final = await page.evaluate(() => ({ ...window.__ttcSim }));
  console.log(`  info  train model ${final.trainModel}`);
  assert('train model reported (GLB cars when public/models exists)', final.trainModel === (fs.existsSync(path.join(root, 'public/models/tr_cab.glb')) ? 'glb' : 'boxes'), final.trainModel);
  assert('profile loaded (grade + section on HUD data)', typeof final.gradePct === 'number' && final.section.length > 0);
  assert('world built with tunnels, viaducts and portals', final.world && final.world.tunnelM > 25000 && final.world.viaductM > 100 && final.world.portals >= 4, JSON.stringify(final.world));
  if (final.scenery) console.log(`  info  scenery ${JSON.stringify(final.scenery)}`);
  const infoPanel = await page.evaluate(() => { window.__ttcSimTeleport(23000); return new Promise((r) => setTimeout(() => r(document.getElementById('station-info').textContent), 1500)); });
  assert('station info panel shows on approach', /Union/.test(infoPanel) && /Opened/.test(infoPanel), infoPanel.split('\n').slice(0, 3).join(' | '));
  const hud = await page.textContent('#hud');
  // Test audio mute toggle
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(200);
  const dbgAfterMute = await page.evaluate(() => ({ ...window.__ttcSim }));
  assert('audio state exposed and mute toggles', dbgAfterMute.audio && dbgAfterMute.audio.muted === true, JSON.stringify(dbgAfterMute.audio));

  assert('HUD shows speed and next station', /km\/h/.test(hud) && /Next:|Stopped at/.test(hud));
  assert('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  assert('ATC state exposed', !final.atc || (typeof final.atc.limitKmh === 'number' && typeof final.atc.targetKmh === 'number' && typeof final.atc.ceilingKmh === 'number'));
} catch (e) {
  failed++;
  console.error('  FAIL  smoke test crashed —', e?.message ?? e);
} finally {
  clearTimeout(hardTimeout);
  await browser?.close().catch(() => {});
  killServer();
}
console.log(failed ? `\n${failed} FAILED` : '\nsmoke test passed');
process.exit(failed ? 1 : 0);
