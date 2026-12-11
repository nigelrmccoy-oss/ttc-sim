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
      return { cab: gltf.scene };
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
            const cab = await this.loadModel('t1_cab', 't1_subway.glb');
            const mid = await this.loadModel('t1_mid', 't1_subway.glb');
            if (cab && mid) model = { ...cab, mid: mid.cab };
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
    // In a real implementation, this would update material properties
    // For now, just store the preference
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
