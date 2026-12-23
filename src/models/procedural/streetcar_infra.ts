import * as THREE from 'three';

/**
 * TTC 910: streetcar and bus infrastructure props, built procedurally (no Blender).
 * Generic designs, no transit agency marks.
 * Units are metres, Y up, ground at y = 0; each prop group is centred on its own footprint.
 */

export const STREETCAR_INFRA_NODES = [
  'ocs_pole',
  'ocs_span',
  'bar_signal',
  'track_switch_signal',
  'safety_island',
  'bus_shelter',
] as const;

// Shared module-level materials (flat colours, no textures).
const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9a96, roughness: 0.9 });
const steel = new THREE.MeshStandardMaterial({ color: 0x5a5e62, metalness: 0.6, roughness: 0.45 });
const darkSteel = new THREE.MeshStandardMaterial({ color: 0x2c2e30, metalness: 0.5, roughness: 0.6 });
const wire = new THREE.MeshStandardMaterial({ color: 0x3a2a20, metalness: 0.7, roughness: 0.4 }); // weathered copper
const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.35 });
const benchWood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 });
const signalCase = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });
const canopyRoof = new THREE.MeshStandardMaterial({ color: 0x7d2a26, roughness: 0.6 }); // generic dark red roof, ESTIMATE colour
const tactile = new THREE.MeshStandardMaterial({ color: 0xd8b420, roughness: 0.8 });

function lamp(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, roughness: 0.3 });
}
// Emissive lamp materials named for the game to light (matching BarSignals aspects).
const lampVertical = lamp(0xf4f4f0);
const lampHorizontal = lamp(0xf4f4f0);
const lampAmber = lamp(0xffb000);
const lampSwitch = lamp(0xf4f4f0);
lampVertical.name = 'lamp_vertical';
lampHorizontal.name = 'lamp_horizontal';
lampAmber.name = 'lamp_amber';
lampSwitch.name = 'lamp_switch';

// Shared geometries for repeated parts.
const unitBox = new THREE.BoxGeometry(1, 1, 1);

function box(name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(unitBox, mat);
  m.name = name;
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function cyl(name: string, rTop: number, rBot: number, h: number, x: number, y: number, z: number, mat: THREE.Material, seg = 16): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, Math.min(seg, 32)), mat);
  m.name = name;
  m.position.set(x, y, z);
  return m;
}

function group(name: string, children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  for (const c of children) g.add(c);
  return g;
}

/** Repeated posts as one InstancedMesh. */
function posts(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, positions: [number, number, number][]): THREE.InstancedMesh {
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

const POLE_H = 8.0; // ESTIMATE: steel pole about 8 m
const CONTACT_H = 5.5; // ESTIMATE: contact wire 5.5 m above rail
const SPAN = 10.0; // 10 m span

function ocsPole(): THREE.Group {
  const armLen = 3.0; // ESTIMATE span-wire arm reach
  const arm = box('span_arm', armLen, 0.08, 0.08, armLen / 2 - 0.1, POLE_H - 0.4, 0, steel);
  const brace = box('arm_brace', armLen * 0.8, 0.05, 0.05, armLen * 0.35, POLE_H - 1.1, 0, steel);
  brace.rotation.z = Math.PI / 6;
  return group('ocs_pole', [
    cyl('pole_base', 0.22, 0.26, 0.3, 0, 0.15, 0, concrete),
    cyl('pole', 0.09, 0.14, POLE_H, 0, POLE_H / 2, 0, steel),
    cyl('pole_cap', 0.1, 0.1, 0.08, 0, POLE_H + 0.04, 0, darkSteel),
    arm,
    brace,
  ]);
}

function ocsSpan(): THREE.Group {
  const spanY = CONTACT_H + 0.6; // ESTIMATE span wire above the contact wire
  const sag = 0.25; // ESTIMATE
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-SPAN / 2, spanY, 0),
    new THREE.Vector3(0, spanY - 2 * sag, 0),
    new THREE.Vector3(SPAN / 2, spanY, 0),
  );
  const span = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.012, 6), wire);
  span.name = 'span_wire';
  const hangerLen = spanY - sag - CONTACT_H;
  const contact = cyl('contact_wire', 0.008, 0.008, SPAN, 0, CONTACT_H, 0, wire, 6);
  contact.rotation.z = Math.PI / 2;
  return group('ocs_span', [
    span,
    cyl('hanger', 0.006, 0.006, hangerLen, 0, CONTACT_H + hangerLen / 2, 0, wire, 6),
    box('hanger_clamp', 0.05, 0.05, 0.04, 0, CONTACT_H + 0.02, 0, darkSteel),
    contact,
  ]);
}

function barSignal(): THREE.Group {
  const postH = 3.5; // ESTIMATE, matches BarSignals post height
  const headY = postH + 0.55;
  return group('bar_signal', [
    cyl('post', 0.08, 0.1, postH, 0, postH / 2, 0, darkSteel),
    box('head', 0.5, 1.1, 0.22, 0, headY, 0, signalCase),
    box('hood', 0.56, 0.04, 0.3, 0, headY + 0.57, 0.03, signalCase),
    box('lamp_vertical', 0.1, 0.8, 0.03, -0.12, headY, 0.115, lampVertical),
    box('lamp_horizontal', 0.8, 0.1, 0.03, 0.05, headY - 0.3, 0.115, lampHorizontal),
    (() => {
      const a = cyl('lamp_amber', 0.08, 0.08, 0.03, 0.14, headY + 0.3, 0.12, lampAmber, 20);
      a.rotation.x = Math.PI / 2;
      return a;
    })(),
  ]);
}

function trackSwitchSignal(): THREE.Group {
  const postH = 2.6; // ESTIMATE short pole
  return group('track_switch_signal', [
    cyl('post', 0.05, 0.06, postH, 0, postH / 2, 0, darkSteel),
    box('indicator_box', 0.3, 0.45, 0.2, 0, postH + 0.22, 0, signalCase),
    box('lamp_switch', 0.18, 0.28, 0.02, 0, postH + 0.22, 0.105, lampSwitch),
  ]);
}

function safetyIsland(): THREE.Group {
  const len = 30.0; // ESTIMATE: 30 m raised concrete stop island
  const wid = 1.8; // ESTIMATE
  const h = 0.15; // ESTIMATE raised height
  const railH = 1.0; // ESTIMATE low railing
  const parts: THREE.Object3D[] = [
    box('island', wid, h, len, 0, h / 2, 0, concrete),
    box('tactile_edge', 0.3, 0.01, len - 0.4, -wid / 2 + 0.2, h + 0.005, 0, tactile),
  ];
  const railX = wid / 2 - 0.08;
  const railPosts: [number, number, number][] = [];
  for (let z = -len / 2 + 0.5; z <= len / 2 - 0.5 + 1e-6; z += 2.0) railPosts.push([railX, h + railH / 2, z]);
  parts.push(posts('railing_posts', new THREE.CylinderGeometry(0.025, 0.025, railH, 8), steel, railPosts));
  parts.push(box('railing_top', 0.05, 0.05, len - 1.0, railX, h + railH, 0, steel));
  parts.push(box('railing_mid', 0.03, 0.03, len - 1.0, railX, h + railH * 0.5, 0, steel));
  // canopy over the middle of the island
  const canLen = 6.0; // ESTIMATE
  const canH = 2.6; // ESTIMATE
  const canopyPosts: [number, number, number][] = [];
  for (const z of [-canLen / 2 + 0.3, canLen / 2 - 0.3]) for (const x of [-wid / 2 + 0.3, wid / 2 - 0.3]) canopyPosts.push([x, h + canH / 2, z]);
  parts.push(posts('canopy_posts', new THREE.CylinderGeometry(0.05, 0.05, canH, 10), steel, canopyPosts));
  parts.push(box('canopy_roof', wid + 0.4, 0.1, canLen + 0.4, 0, h + canH + 0.05, 0, canopyRoof));
  return group('safety_island', parts);
}

function busShelter(): THREE.Group {
  const w = 4.0, d = 1.5, h = 2.5; // about 4 x 1.5 x 2.5 m (ESTIMATE)
  const parts: THREE.Object3D[] = [];
  const frame: [number, number, number][] = [];
  for (const x of [-w / 2 + 0.04, 0, w / 2 - 0.04]) frame.push([x, h / 2, -d / 2 + 0.04]);
  for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) frame.push([x, h / 2, d / 2 - 0.04]);
  parts.push(posts('frame_posts', new THREE.BoxGeometry(0.07, h, 0.07), steel, frame));
  parts.push(box('back_glass', w - 0.1, h - 0.3, 0.02, 0, h / 2, -d / 2 + 0.04, glass));
  parts.push(box('side_glass_l', 0.02, h - 0.3, d - 0.1, -w / 2 + 0.04, h / 2, 0, glass));
  parts.push(box('side_glass_r', 0.02, h - 0.3, d - 0.1, w / 2 - 0.04, h / 2, 0, glass));
  parts.push(box('roof', w + 0.2, 0.08, d + 0.2, 0, h + 0.04, 0, steel));
  // bench
  parts.push(box('bench_seat', 2.0, 0.05, 0.4, 0, 0.45, -d / 2 + 0.3, benchWood));
  parts.push(box('bench_back', 2.0, 0.35, 0.04, 0, 0.75, -d / 2 + 0.12, benchWood));
  const legs: [number, number, number][] = [[-0.9, 0.225, -d / 2 + 0.3], [0.9, 0.225, -d / 2 + 0.3]];
  parts.push(posts('bench_legs', new THREE.BoxGeometry(0.05, 0.45, 0.36), steel, legs));
  return group('bus_shelter', parts);
}

/** Builds all streetcar/bus infrastructure props as one group named streetcar_infra. */
export function buildStreetcarInfra(): THREE.Group {
  return group('streetcar_infra', [ocsPole(), ocsSpan(), barSignal(), trackSwitchSignal(), safetyIsland(), busShelter()]);
}
