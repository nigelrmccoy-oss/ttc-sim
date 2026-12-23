import * as THREE from 'three';

/**
 * TTC 911: modular underground subway station and tunnel kit, built procedurally (no Blender).
 * Used where photoreal tiles can't see. Generic TTC-era look in colours and shapes only;
 * no station names or fonts.
 * Units are metres, Y up, rail level at y = 0; modules run along Z and are centred on
 * their own footprint. Tracks run along Z at x = +/- TRACK_OFFSET in double-track modules.
 */

export const SUBWAY_STATION_KIT_NODES = [
  'platform_side_10m',
  'platform_centre_10m',
  'platform_end',
  'tunnel_box_10m',
  'tunnel_tube_10m',
  'tunnel_portal',
  'crossover_box_20m',
] as const;

// Shared module-level materials (flat colours, no textures).
const concrete = new THREE.MeshStandardMaterial({ color: 0x8e8e8a, roughness: 0.9 });
const concreteDark = new THREE.MeshStandardMaterial({ color: 0x5e5e5a, roughness: 0.95 });
const platformTop = new THREE.MeshStandardMaterial({ color: 0xa8a49a, roughness: 0.85 });
const steel = new THREE.MeshStandardMaterial({ color: 0x5a5e62, metalness: 0.6, roughness: 0.45 });
const railSteel = new THREE.MeshStandardMaterial({ color: 0x6a6058, metalness: 0.7, roughness: 0.4 });
const cable = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.7 });
const wood = new THREE.MeshStandardMaterial({ color: 0x6b5336, roughness: 0.85 });
const tactile = new THREE.MeshStandardMaterial({ color: 0xd8b420, roughness: 0.8 });
const signPanel = new THREE.MeshStandardMaterial({ color: 0x202830, roughness: 0.5 });
/** Plain coloured tile panels; the game can recolour this material per station. */
const wallTile = new THREE.MeshStandardMaterial({ color: 0xd9c89a, roughness: 0.35 });
wallTile.name = 'wall_tile';
/** Linear ceiling light fixtures. */
const lampCeiling = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff2cc, emissiveIntensity: 1.2, roughness: 0.3 });
lampCeiling.name = 'lamp_ceiling';

const unitBox = new THREE.BoxGeometry(1, 1, 1);

function box(name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(unitBox, mat);
  m.name = name;
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function group(name: string, children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  for (const c of children) g.add(c);
  return g;
}

function instances(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, positions: [number, number, number][]): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, positions.length);
  im.name = name;
  const m = new THREE.Matrix4();
  positions.forEach((p, i) => {
    m.makeTranslation(p[0], p[1], p[2]);
    im.setMatrixAt(i, m);
  });
  im.instanceMatrix.needsUpdate = true;
  return im;
}

const MODULE = 10.0;
const PLATFORM_H = 1.1; // ESTIMATE: platform edge about 1.1 m above rail (matches TR floor height)
const PLATFORM_W = 3.6; // ESTIMATE side platform width
const TRACK_OFFSET = 1.65; // ESTIMATE: half of ~3.3 m track centres (side platforms, tunnels)
const CENTRE_TRACK_OFFSET = 3.9; // ESTIMATE: tracks spread around a ~6 m centre platform
const GAUGE = 1.495; // TTC gauge 4 ft 10 7/8 in
const CEILING_H = 4.6; // ESTIMATE station ceiling above rail

function rails(zs: number, x: number, len: number): THREE.Object3D[] {
  return [
    box('rail_l', 0.07, 0.15, len, x - GAUGE / 2, 0.075, zs, railSteel),
    box('rail_r', 0.07, 0.15, len, x + GAUGE / 2, 0.075, zs, railSteel),
  ];
}

function ceilingLights(x: number, len: number, y: number, name: string): THREE.InstancedMesh {
  const pos: [number, number, number][] = [];
  for (let z = -len / 2 + 1.25; z < len / 2; z += 2.5) pos.push([x, y, z]);
  return instances(name, new THREE.BoxGeometry(0.25, 0.06, 1.4), lampCeiling, pos);
}

function tileWall(name: string, x: number, len: number, y0: number, y1: number, face: 1 | -1): THREE.Object3D[] {
  const parts: THREE.Object3D[] = [
    box(name, 0.2, y1 - y0, len, x, (y0 + y1) / 2, 0, concrete),
    box(name + '_tiles', 0.03, y1 - y0 - 0.6, len - 0.2, x + face * 0.115, (y0 + y1) / 2 + 0.1, 0, wallTile),
  ];
  return parts;
}

function platformSide(): THREE.Group {
  const edge = TRACK_OFFSET + GAUGE / 2 + 0.75; // ESTIMATE platform edge offset from track centre
  const cx = edge + PLATFORM_W / 2;
  const wallX = edge + PLATFORM_W + 0.1;
  const parts: THREE.Object3D[] = [
    box('track_bed', 4.2, 0.3, MODULE, 0, -0.15, 0, concreteDark),
    ...rails(0, 0, MODULE),
    box('platform', PLATFORM_W, PLATFORM_H, MODULE, cx, PLATFORM_H / 2, 0, platformTop),
    box('tactile_strip', 0.6, 0.012, MODULE, edge + 0.3, PLATFORM_H + 0.006, 0, tactile),
    ...tileWall('wall', wallX, MODULE, 0, CEILING_H, -1),
    box('ceiling', wallX + 0.2 + 2.1, 0.3, MODULE, (wallX + 0.2 - 2.1) / 2, CEILING_H + 0.15, 0, concrete),
    ceilingLights(cx, MODULE, CEILING_H - 0.03, 'ceiling_lights'),
  ];
  return group('platform_side_10m', parts);
}

function platformCentre(): THREE.Group {
  const edge = CENTRE_TRACK_OFFSET - GAUGE / 2 - 0.75; // ESTIMATE platform half-width (~2.4 m)
  const parts: THREE.Object3D[] = [box('track_bed', 2 * CENTRE_TRACK_OFFSET + 4.0, 0.3, MODULE, 0, -0.15, 0, concreteDark)];
  for (const s of [-1, 1]) {
    parts.push(...rails(0, s * CENTRE_TRACK_OFFSET, MODULE));
    parts.push(box('tactile_strip', 0.6, 0.012, MODULE, s * (edge - 0.3), PLATFORM_H + 0.006, 0, tactile));
    parts.push(...tileWall('wall', s * (CENTRE_TRACK_OFFSET + 2.6), MODULE, 0, CEILING_H, s === 1 ? -1 : 1)); // ESTIMATE outer wall
  }
  parts.push(box('platform', 2 * edge, PLATFORM_H, MODULE, 0, PLATFORM_H / 2, 0, platformTop));
  const outer = CENTRE_TRACK_OFFSET + 2.6; // ESTIMATE outer wall beyond the tracks
  parts.push(box('ceiling', 2 * outer + 0.4, 0.3, MODULE, 0, CEILING_H + 0.15, 0, concrete));
  parts.push(ceilingLights(-1.0, MODULE, CEILING_H - 0.03, 'ceiling_lights_l'));
  parts.push(ceilingLights(1.0, MODULE, CEILING_H - 0.03, 'ceiling_lights_r'));
  // columns down the centre of the island platform
  const cols: [number, number, number][] = [];
  for (let z = -MODULE / 2 + 2.5; z < MODULE / 2; z += 5.0) cols.push([0, (PLATFORM_H + CEILING_H) / 2, z]);
  parts.push(instances('columns', new THREE.BoxGeometry(0.4, CEILING_H - PLATFORM_H, 0.4), concrete, cols));
  return group('platform_centre_10m', parts);
}

function platformEnd(): THREE.Group {
  const w = 7.0; // ESTIMATE end wall width
  const parts: THREE.Object3D[] = [
    ...tileWall('end_wall', 0, w, 0, CEILING_H, 1).map((o, i) => {
      // rotate the wall pieces so the end wall faces along Z
      o.rotation.y = Math.PI / 2;
      o.position.set(o.position.z, o.position.y, -o.position.x + 0);
      if (i === 1) o.position.z += 0.0;
      return o;
    }),
    box('blank_sign_panel', 1.8, 0.6, 0.04, 0, 3.2, 0.14, signPanel),
  ];
  // stairs up from platform level
  const steps = 8;
  const rise = 0.18, run = 0.3; // ESTIMATE
  const stairW = 2.4;
  for (let i = 0; i < steps; i++) {
    parts.push(box('step', stairW, PLATFORM_H + rise * (i + 1), run, 1.8, (PLATFORM_H + rise * (i + 1)) / 2, 0.3 + run * (i + 0.5), concrete));
  }
  parts.push(box('landing_floor', w, PLATFORM_H, 3.0, 0, PLATFORM_H / 2, -1.5, platformTop));
  for (const s of [-1, 1]) {
    const rail = box('stair_rail', 0.04, 0.04, run * steps * 1.15, 1.8 + s * (stairW / 2 + 0.05), PLATFORM_H + 1.0 + rise * steps / 2, 0.3 + run * steps / 2, steel);
    rail.rotation.x = -Math.atan2(rise, run);
    parts.push(rail);
  }
  return group('platform_end', parts);
}

function cableTray(x: number, y: number, len: number): THREE.Object3D[] {
  return [
    box('cable_tray', 0.3, 0.04, len, x, y, 0, steel),
    box('cables', 0.22, 0.06, len, x, y + 0.05, 0, cable),
  ];
}

function thirdRail(x: number, len: number): THREE.Object3D[] {
  return [
    box('third_rail', 0.06, 0.1, len, x, 0.25, 0, railSteel),
    box('third_rail_cover', 0.2, 0.03, len, x, 0.36, 0, wood),
  ];
}

function tunnelBox(len: number, width: number, height: number, name: string, tracks: number[]): THREE.Group {
  const t = 0.4; // ESTIMATE wall thickness
  const parts: THREE.Object3D[] = [
    box('floor', width + 2 * t, 0.4, len, 0, -0.2, 0, concreteDark),
    box('wall_l', t, height, len, -(width / 2 + t / 2), height / 2, 0, concrete),
    box('wall_r', t, height, len, width / 2 + t / 2, height / 2, 0, concrete),
    box('roof', width + 2 * t, t, len, 0, height + t / 2, 0, concrete),
  ];
  for (const x of tracks) parts.push(...rails(0, x, len));
  parts.push(...cableTray(-(width / 2 - 0.2), height - 0.8, len));
  parts.push(box('walkway', 0.6, 0.25, len, width / 2 - 0.3, 0.125, 0, concrete));
  parts.push(...thirdRail(tracks[0] - GAUGE / 2 - 0.45, len));
  return group(name, parts);
}

function tunnelTube(): THREE.Group {
  const dia = 5.4; // ESTIMATE single-track bored tube diameter
  const r = dia / 2;
  const cy = r - 0.6; // ESTIMATE tube centre above rail so the invert sits below rail level
  const seg = 32;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.3, MODULE, seg, 1, true), concrete);
  ring.name = 'tube_lining';
  ring.rotation.x = Math.PI / 2;
  ring.position.y = cy;
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(r, r, MODULE, seg, 1, true), concreteDark);
  inner.name = 'tube_inner';
  inner.rotation.x = Math.PI / 2;
  inner.position.y = cy;
  (inner.material as THREE.MeshStandardMaterial).side = THREE.BackSide;
  const parts: THREE.Object3D[] = [
    ring,
    inner,
    box('invert', dia - 0.6, 0.4, MODULE, 0, -0.2, 0, concreteDark),
    ...rails(0, 0, MODULE),
    ...cableTray(-(r - 0.35), 2.6, MODULE),
    box('walkway', 0.6, 0.25, MODULE, r - 0.55, 0.125, 0, concrete),
    ...thirdRail(GAUGE / 2 + 0.45, MODULE),
  ];
  return group('tunnel_tube_10m', parts);
}

function tunnelPortal(): THREE.Group {
  const w = 11.0, h = 6.6, t = 0.8; // ESTIMATE portal face for a double-track box
  const openW = 8.5, openH = 5.0;
  const parts: THREE.Object3D[] = [
    box('portal_side_l', (w - openW) / 2, h, t, -(openW / 2 + (w - openW) / 4), h / 2, 0, concrete),
    box('portal_side_r', (w - openW) / 2, h, t, openW / 2 + (w - openW) / 4, h / 2, 0, concrete),
    box('portal_lintel', openW, h - openH, t, 0, openH + (h - openH) / 2, 0, concrete),
    box('portal_coping', w + 0.3, 0.25, t + 0.2, 0, h + 0.125, 0, concreteDark),
    box('wing_l', 0.4, 3.0, 3.0, -(w / 2 + 0.2), 1.5, -1.5 - t / 2, concrete),
    box('wing_r', 0.4, 3.0, 3.0, w / 2 + 0.2, 1.5, -1.5 - t / 2, concrete),
  ];
  for (const s of [-1, 1]) parts.push(...rails(0, s * TRACK_OFFSET, 4.0));
  return group('tunnel_portal', parts);
}

/** Builds the modular station/tunnel kit as one group named subway_station_kit. */
export function buildSubwayStationKit(): THREE.Group {
  return group('subway_station_kit', [
    platformSide(),
    platformCentre(),
    platformEnd(),
    tunnelBox(MODULE, 8.5, 5.0, 'tunnel_box_10m', [-TRACK_OFFSET, TRACK_OFFSET]), // ESTIMATE 8.5 x 5 m
    tunnelTube(),
    tunnelPortal(),
    tunnelBox(20.0, 11.5, 5.0, 'crossover_box_20m', [-TRACK_OFFSET, TRACK_OFFSET]), // ESTIMATE wider box for a crossover
  ]);
}
