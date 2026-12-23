import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type Mode = 'subway' | 'lrt' | 'streetcar' | 'bus';
type Livery = 'ttc' | 'grt';

interface VehicleModel {
  cab: THREE.Object3D;
  mid?: THREE.Object3D;
  doorNodes?: string[];
  pantographNode?: string;
  trolleyPoleNode?: string;
  wheelNodes?: string[];
}

interface VehicleChoice {
  streetcar: 'flexity' | 'clrv' | 'alrv' | 'pcc';
  lrt: 'flexity_freedom' | 'citadis_spirit';
  subway: 'tr' | 't1';
  bus: 'nova_lfs' | 'xcelsior' | 'artic';
}

interface VehicleConfig {
  mode: Mode;
  choice: keyof VehicleChoice;
  livery?: Livery;
}

/**
 * Loads vehicle models from GLB files with fallback to box models if files are missing.
 * Animates doors, pantograph, trolley pole and wheels.
 */
export class Vehicles {
  private models: Map<string, VehicleModel> = new Map();
  private loader = new GLTFLoader();
  private basePath = './models/';
  private livery: Livery = 'ttc';

  /**
   * Loads a vehicle model from GLB file. Returns null if file is missing.
   */
  private async loadModel(key: string, file: string): Promise<VehicleModel | null> {
    try {
      const gltf = await this.loader.loadAsync(`${this.basePath}${file}`);
      // Cap metalness for better visibility in game
      gltf.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && 'metalness' in m && m.metalness > 0.35) {
          m.metalness = 0.35;
        }
      });
      const model: VehicleModel = { cab: gltf.scene, ...collectNodes(gltf.scene) };
      if (key.startsWith('t1_')) {
        // Line 2 T1: separate cab and mid car nodes when the GLB has them.
        const cabNode = gltf.scene.getObjectByName('t1_cab');
        const midNode = gltf.scene.getObjectByName('t1_mid');
        if (cabNode) model.cab = cabNode;
        if (midNode) model.mid = midNode;
      }
      this.applyLiveryTo(gltf.scene);
      return model;
    } catch {
      return null;
    }
  }

  /**
   * Loads all vehicle models for the given mode and choice.
   */
  async load(mode: Mode, choice: keyof VehicleChoice): Promise<void> {
    const key = `${mode}_${choice}`;
    if (this.models.has(key)) return;

    let model: VehicleModel | null = null;
    switch (mode) {
      case 'streetcar':
        switch (choice as 'flexity' | 'clrv' | 'alrv' | 'pcc') {
          case 'flexity': model = await this.loadModel(key, 'flexity_outlook.glb'); break;
          case 'clrv': model = await this.loadModel(key, 'clrv.glb'); break;
          case 'alrv': model = await this.loadModel(key, 'alrv.glb'); break;
          case 'pcc': model = await this.loadModel(key, 'pcc.glb'); break;
        }
        break;

      case 'lrt':
        switch (choice as 'flexity_freedom' | 'citadis_spirit') {
          case 'flexity_freedom': model = await this.loadModel(key, 'flexity_freedom.glb'); break;
          case 'citadis_spirit': model = await this.loadModel(key, 'citadis_spirit.glb'); break;
        }
        break;

      case 'subway':
        switch (choice as 'tr' | 't1') {
          case 'tr': model = await this.loadModel(key, 'tr_cab.glb'); break;
          case 't1': {
            // One load of t1_subway.glb; loadModel picks out the t1_cab / t1_mid nodes when present.
            model = await this.loadModel('t1_cab', 't1_subway.glb');
            break;
          }
        }
        break;

      case 'bus':
        switch (choice as 'nova_lfs' | 'xcelsior' | 'artic') {
          case 'nova_lfs': model = await this.loadModel(key, 'bus_nova_lfs.glb'); break;
          case 'xcelsior': model = await this.loadModel(key, 'bus_xcelsior.glb'); break;
          case 'artic': model = await this.loadModel(key, 'bus_artic.glb'); break;
        }
        break;
    }

    if (model) {
      this.models.set(key, model);
    }
  }

  /** Shows the chosen livery material (livery_ttc by default, livery_grt via ?livery=grt) and hides the other. */
  private applyLiveryTo(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const names = mats.map((m) => (m && m.name ? m.name : ''));
      if (!names.some((n) => n === 'livery_ttc' || n === 'livery_grt')) return;
      const want = 'livery_' + this.livery;
      // A mesh painted with only the other livery is hidden; shared meshes keep their material.
      if (names.every((n) => n.startsWith('livery_') && n !== want)) mesh.visible = false;
      else if (names.some((n) => n === want)) mesh.visible = true;
    });
  }

  /**
   * Gets a vehicle model instance. Returns null if not loaded or missing.
   */
  get(mode: Mode, choice: keyof VehicleChoice): VehicleModel | null {
    const key = `${mode}_${choice}`;
    return this.models.get(key) || null;
  }

  /**
   * Sets the livery for bus models.
   */
  setLivery(livery: Livery = 'ttc'): void {
    this.livery = livery;
    for (const m of this.models.values()) {
      this.applyLiveryTo(m.cab);
      if (m.mid && m.mid !== m.cab) this.applyLiveryTo(m.mid);
    }
  }

  /** Door animation: swings/slides every door_* node between closed and open. open = 0..1. */
  setDoors(model: VehicleModel, open: number): void {
    const t = Math.max(0, Math.min(1, open));
    for (const root of [model.cab, model.mid]) {
      if (!root) continue;
      for (const name of model.doorNodes ?? []) {
        const d = root.getObjectByName(name);
        if (!d) continue;
        if (d.userData.closedX === undefined) d.userData.closedX = d.position.x;
        const dir = /(_l|left)/i.test(name) ? -1 : 1;
        d.position.x = (d.userData.closedX as number) + dir * 0.8 * t; // ESTIMATE door travel 0.8 m
      }
    }
  }

  /** Spins wheel nodes by the distance rolled (metres) and wheel radius. */
  spinWheels(model: VehicleModel, distanceM: number, radiusM = 0.33): void { // ESTIMATE wheel radius
    for (const root of [model.cab, model.mid]) {
      if (!root) continue;
      for (const name of model.wheelNodes ?? []) {
        const w = root.getObjectByName(name);
        if (w) w.rotation.x += distanceM / radiusM;
      }
    }
  }

  /** Raises (up = true) or lowers the pantograph / trolley pole node. */
  setCollector(model: VehicleModel, up: boolean): void {
    for (const name of [model.pantographNode, model.trolleyPoleNode]) {
      if (!name) continue;
      const n = model.cab.getObjectByName(name);
      if (n) n.rotation.x = up ? 0 : -0.35; // ESTIMATE lowered angle
    }
  }

  /** ALRV: bends section_A / section_B about the articulation for the curve under the car. */
  bendArticulation(model: VehicleModel, angleRad: number): void {
    const a = model.cab.getObjectByName('section_A');
    const b = model.cab.getObjectByName('section_B');
    if (a && b) b.rotation.y = a.rotation.y + angleRad;
  }

  /** Bus variants: keep only the chosen variant node visible when the GLB contains several. */
  static showBusVariant(root: THREE.Object3D, variant: string): void {
    const all = ['lfs_diesel', 'lfs_hybrid', 'lfs_electric', 'xd40', 'xde40', 'xe40', 'lfs_artic', 'xde60'];
    const present = all.filter((v) => root.getObjectByName(v));
    if (present.length < 2 || !present.includes(variant)) return;
    for (const v of present) {
      const n = root.getObjectByName(v);
      if (n) n.visible = v === variant;
    }
  }

  /**
   * Creates a box fallback model for the given mode.
   */
  createBoxFallback(mode: Mode): THREE.Group {
    const group = new THREE.Group();
    // ESTIMATE dimensions based on typical vehicle sizes
    let width = 2.5, height = 3.5, length = 18;
    switch (mode) {
      case 'streetcar': width = 2.6; height = 3.7; length = 24; break;
      case 'lrt': width = 2.65; height = 3.8; length = 30; break;
      case 'subway': width = 3.1; height = 3.65; length = 24; break;
      case 'bus': width = 2.55; height = 3.7; length = 12; break;
    }

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, length),
      new THREE.MeshStandardMaterial({ color: 0xc4c9ce, metalness: 0.6, roughness: 0.45 })
    );
    group.add(body);
    return group;
  }
}

/** Finds animatable node names: door_*, pantograph, trolley_pole and wheels. */
function collectNodes(root: THREE.Object3D): Pick<VehicleModel, 'doorNodes' | 'pantographNode' | 'trolleyPoleNode' | 'wheelNodes'> {
  const doorNodes: string[] = [];
  const wheelNodes: string[] = [];
  let pantographNode: string | undefined;
  let trolleyPoleNode: string | undefined;
  root.traverse((o) => {
    const n = o.name || '';
    if (/^door_/i.test(n)) doorNodes.push(n);
    else if (/wheel/i.test(n)) wheelNodes.push(n);
    if (!pantographNode && /^pantograph/i.test(n)) pantographNode = n;
    if (!trolleyPoleNode && /^trolley_pole/i.test(n)) trolleyPoleNode = n;
  });
  return { doorNodes, pantographNode, trolleyPoleNode, wheelNodes };
}
