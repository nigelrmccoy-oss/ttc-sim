import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Input } from './Input';
import { PhotorealTiles, type PhotorealStatus } from './PhotorealTiles';
import { CONSIST_LENGTH_M, LINE_SPEED_KMH, TrainPhysics, kmh, tractionLimit } from './Physics';
import { buildScenery, type CorridorData, type SceneryStats } from './Scenery';
import { Terrain } from './Terrain';
import { Track, type LineData, type ProfileData, type StationInfo } from './Track';
import { Train } from './Train';
import { buildWorld, layoutStations, type StationLayout, type WorldStats } from './World';
import { Atc, type AtcState } from './Atc';
import { TrainAudio } from './Audio';
import { samplePower, type SubstationSite, type PowerSample } from './TractionPower';
import { ACTIVITIES } from './Activities';
import { CameraRig, type CameraMode } from './Cameras';
import { Weather } from './Weather';
import { DoorCycle } from './DoorCycle';
import { BusBody, BusAudio, BUS_LENGTH_M } from './Bus';
import { loadRouteIndex } from './Routes';
import { showMenu, isNightPicked } from './Menu';
import { Vehicles } from './Vehicles';

/** Interface for cab gauge state */
interface CabGaugeState {
  /** Current speed in m/s */
  speedMs: number;
  /** Current lever position (-1 to 1) */
  lever: number;
  /** Emergency brake active */
  emergency: boolean;
  /** Power scale (0-1) */
  powerScale: number;
  /** Door status (true = open) */
  doorsOpen?: boolean;
}

/** Class to render cab gauges */
class CabGauges {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private state: CabGaugeState = {
    speedMs: 0,
    lever: 0,
    emergency: false,
    powerScale: 1,
    doorsOpen: false
  };
  private visible: boolean = false;

  constructor(canvasId: string = 'cab-gauges') {
    const canvas = document.getElementById(canvasId) as HTMLCanvasElement;
    if (!canvas) {
      throw new Error(`Canvas element with id '${canvasId}' not found`);
    }
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;

    // Set canvas size
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const parent = this.canvas.parentElement;
    const width = parent?.clientWidth || 340;
    const height = parent?.clientHeight || 250;
    this.canvas.width = width;
    this.canvas.height = height;
    if (this.visible) {
      this.draw();
    }
  }

  /** Show or hide the gauge panel */
  setVisible(visible: boolean): void {
    this.visible = visible;
    const panel = document.getElementById('cab-gauges-panel');
    if (panel) panel.hidden = !visible;
    this.canvas.style.display = visible ? 'block' : 'none';
    if (visible) {
      this.resize();
      this.draw();
    } else {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /** Update the gauge state with new values */
  update(state: Partial<CabGaugeState>): void {
    this.state = { ...this.state, ...state };
    if (this.visible) {
      this.draw();
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;

    // Clear canvas
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);

    // Draw gauge panel background
    ctx.fillStyle = '#111';
    ctx.fillRect(10, 10, width - 20, height - 20);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, width - 20, height - 20);

    // Draw title
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('TTC TS2a Cab Gauges', width / 2, 30);

    // Speedometer (top-left)
    this.drawSpeedometer(width, height);

    // Brake effort gauge (top-right)
    this.drawBrakeGauge(width, height);

    // Motor current meter (middle-left)
    this.drawMotorCurrent(width, height);

    // Line voltage meter (middle-right)
    this.drawLineVoltage(width, height);

    // Door status lamp (bottom-center)
    this.drawDoorLamp(width, height);
  }

  private drawSpeedometer(width: number, height: number): void {
    const ctx = this.ctx;
    const x = 30;
    const y = 50;
    const size = 80;

    // Draw speedometer arc
    ctx.strokeStyle = '#444';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(x + size/2, y + size/2, size/2 - 10, -Math.PI/6, Math.PI/6);
    ctx.stroke();

    // Draw speedometer needle
    const speedKmh = this.state.speedMs * 3.6;
    const maxSpeed = 90; // km/h
    const angle = (-Math.PI/6) + (speedKmh / maxSpeed) * (Math.PI/3);
    ctx.strokeStyle = '#ff0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x + size/2, y + size/2);
    ctx.lineTo(
      x + size/2 + Math.cos(angle) * (size/2 - 15),
      y + size/2 + Math.sin(angle) * (size/2 - 15)
    );
    ctx.stroke();

    // Draw speed value
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(speedKmh)} km/h`, x + size/2, y + size + 30);
  }

  private drawBrakeGauge(width: number, height: number): void {
    const ctx = this.ctx;
    const x = width - 110;
    const y = 50;
    const size = 80;

    // Draw brake percentage
    const brakePercent = Math.abs(this.state.lever) * 100;
    const emergency = this.state.emergency ? 'EMERGENCY' : '';

    ctx.fillStyle = this.state.lever < 0 ? '#f00' : '#0f0';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(brakePercent)}%`, x + size/2, y + size/2 - 5);
    ctx.fillText(emergency, x + size/2, y + size/2 + 20);
  }

  private drawMotorCurrent(width: number, height: number): void {
    const ctx = this.ctx;
    const x = 30;
    const y = 160;
    const size = 80;

    // ESTIMATE: motor current based on lever position and power
    const current = Math.round(this.state.lever * this.state.powerScale * 400);

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('Motor Current', x + size/2, y - 10);
    ctx.fillText(`${current} A`, x + size/2, y + size/2);

    // Draw current meter
    ctx.strokeStyle = '#444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + size/2);
    ctx.lineTo(x + size, y + size/2);
    ctx.stroke();

    // Draw current level
    const currentPercent = (current / 500) * size;
    ctx.fillStyle = '#0ff';
    ctx.fillRect(x, y + size/2 - 2, currentPercent, 4);
  }

  private drawLineVoltage(width: number, height: number): void {
    const ctx = this.ctx;
    const x = width - 110;
    const y = 160;
    const size = 80;

    // ESTIMATE: line voltage based on power scale
    const voltage = Math.round(600 * this.state.powerScale);

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('Line Voltage', x + size/2, y - 10);
    ctx.fillText(`${voltage} V`, x + size/2, y + size/2);

    // Draw voltage meter
    ctx.strokeStyle = '#444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + size/2);
    ctx.lineTo(x + size, y + size/2);
    ctx.stroke();

    // Draw voltage level
    const voltagePercent = (voltage / 600) * size;
    ctx.fillStyle = '#f0f';
    ctx.fillRect(x, y + size/2 - 2, voltagePercent, 4);
  }

  private drawDoorLamp(width: number, height: number): void {
    const ctx = this.ctx;
    const x = width / 2 - 20;
    const y = height - 60;

    // Draw door status lamp
    ctx.fillStyle = this.state.doorsOpen ? '#f00' : '#0f0';
    ctx.beginPath();
    ctx.arc(x + 20, y + 20, 15, 0, Math.PI * 2);
    ctx.fill();

    // Draw door label
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(this.state.doorsOpen ? 'DOORS OPEN' : 'DOORS CLOSED', width / 2, y + 50);
  }
}

const FIXED_DT = 1 / 120;
/** ESTIMATE: tolerance for a "good" platform stop, metres either side of the stop mark. */
export const STOP_TOLERANCE_M = 3;
/** Show the station info panel within this distance of the next stop mark. */
export const STATION_INFO_RANGE_M = 700;
/** Sun direction (ESTIMATE: mid-afternoon, from the south-west). */
const SUN_ELEVATION_DEG = 38, SUN_AZIMUTH_DEG = 215;
/** Shadow box around the camera (m). */
const SHADOW_HALF_M = 110;

export interface GameData {
  line: LineData;
  profile: ProfileData | null;
  stations: StationInfo[];
  terrain: { index: ConstructorParameters<typeof Terrain>[0]; bin: ArrayBuffer } | null;
  imagery: ConstructorParameters<typeof Terrain>[2];
  corridor: CorridorData | null;
  speed?: { sections: { s0: number; s1: number; limitKmh: number }[] } | null;
  substations?: SubstationSite[] | null;
  mode?: 'subway' | 'lrt' | 'streetcar' | 'bus';
}

export interface SimDebug {
  frames: number;
  headS: number;
  speedKmh: number;
  lever: number;
  stations: number;
  trackLengthM: number;
  gradePct: number;
  railElevM: number;
  section: string;
  fps: number;
  drawCalls: number;
  triangles: number;
  hiResTiles: number;
  /** 'glb' when the TR models from public/models/ are in use, else 'boxes'. */
  trainModel: 'glb' | 'boxes';
  world?: WorldStats;
  scenery?: SceneryStats;
  atc?: AtcState;
  power?: PowerSample;
  photorealStatus?: PhotorealStatus;
  audio?: { started: boolean; muted: boolean };
  doors?: string;
  camera?: string;
  weather?: string;
}

export interface ActivityState {
  activityId: string;
  scheduledStops: Array<{
    stationId: string;
    arriveTime: string;
    departTime: string;
    dwellMinutes: number;
    platform?: string | null;
    isTerminus: boolean;
  }>;
  score: number;
  penalties: {
    overspeed: number;
    hardBraking: number;
    missedStops: number;
    earlyDepartures: number;
  };
  currentStopIndex: number;
  started: boolean;
  completed: boolean;
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 4000);
  readonly track: Track;
  readonly layouts: StationLayout[];
  readonly physics: TrainPhysics;
  readonly input = new Input();
  readonly train = new Train();
  readonly terrain: Terrain | null = null;
  private sun = new THREE.DirectionalLight(0xfff4e5, 2.6);
  private hemi = new THREE.HemisphereLight(0xcfe0f5, 0x5a5146, 0.9);
  private headlight = new THREE.SpotLight(0xfff2d8, 120, 260, 0.5, 0.8, 1.0);
  private photorealTiles: PhotorealTiles | null = null;
  private sunDir = new THREE.Vector3();
  private cabView = true;
  private photorealMode = false;
  private cabGauges: CabGauges | null = null;
  private trackMonitorVisible = false;
  private acc = 0;
  private last = performance.now();
  private fpsT = 0;
  private fpsN = 0;
  private imageryT = 0;
  private lastSpeed = 0;
  readonly debug: SimDebug;
  private atc: Atc | null = null;
  private substations: SubstationSite[] | null = null;
  private _mode: 'subway' | 'lrt' | 'streetcar' | 'bus' = 'subway';
  private lineSpeedKmh: number = LINE_SPEED_KMH;
  private activityState: ActivityState | null = null;
  // TTC TS3b cameras
  private cameraRig: CameraRig;
  private cameraMode: CameraMode = 'cab';
  private cameraLabel: HTMLDivElement | null = null;
  private cameraLabelTimer = 0;
  // TTC TS5b weather
  private weather = new Weather();
  private weatherPreset = 0; // 0 clear, 1 rain, 2 snow
  private night = false;
  // TTC 13 doors
  private doors = new DoorCycle();
  private doorOpenReq = false;
  private doorCloseReq = false;
  private doorPhaseSeen: string = 'closed';
  // TTC 40 bus mode
  private bus: BusBody | null = null;
  private busAudio: BusAudio | null = null;
  private busWasAtStop = false;
  // TTC 90 help
  private helpTimer = 0;

  get mode(): 'subway' | 'lrt' | 'streetcar' | 'bus' {
    return this._mode;
  }

  /** Load an activity by ID and start it */
  loadAndStartActivity(activityId: string): void {
    const activity = ACTIVITIES.find(a => a.id === activityId);
    if (activity) {
      this.startActivity(activity.id, activity.scheduledStops);
    } else {
      console.warn(`Activity ${activityId} not found`);
    }
  }

  /** Start an activity run with scoring */
  startActivity(activityId: string, scheduledStops: Array<{
    stationId: string;
    arriveTime: string;
    departTime: string;
    dwellMinutes: number;
    platform?: string | null;
    isTerminus: boolean;
  }>): void {
    this.activityState = {
      activityId,
      scheduledStops,
      score: 0,
      penalties: {
        overspeed: 0,
        hardBraking: 0,
        missedStops: 0,
        earlyDepartures: 0
      },
      currentStopIndex: 0,
      started: false,
      completed: false
    };
  }

  /** End the current activity and show final score */
  endActivity(): void {
    if (!this.activityState) return;

    this.activityState.completed = true;
    this.showFinalScore();
  }

  private showFinalScore(): void {
    if (!this.activityState) return;

    const baseScore = 1000; // Base score for completing the activity
    const penaltyTotal = Object.values(this.activityState.penalties).reduce((sum, p) => sum + p, 0);
    const finalScore = Math.max(0, baseScore - penaltyTotal * 10);

    // Create overlay element
    const overlay = document.createElement('div');
    overlay.id = 'activity-score-overlay';
    overlay.style.position = 'absolute';
    overlay.style.top = '50%';
    overlay.style.left = '50%';
    overlay.style.transform = 'translate(-50%, -50%)';
    overlay.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
    overlay.style.color = 'white';
    overlay.style.padding = '20px';
    overlay.style.borderRadius = '10px';
    overlay.style.fontFamily = 'Arial, sans-serif';
    overlay.style.textAlign = 'center';
    overlay.style.zIndex = '1000';
    overlay.style.width = '80%';
    overlay.style.maxWidth = '500px';

    const title = document.createElement('h2');
    title.textContent = 'Activity Complete!';
    title.style.marginTop = '0';

    const scoreDisplay = document.createElement('div');
    scoreDisplay.style.fontSize = '2em';
    scoreDisplay.style.fontWeight = 'bold';
    scoreDisplay.style.margin = '20px 0';
    scoreDisplay.textContent = `Final Score: ${finalScore}`;

    const details = document.createElement('div');
    details.style.marginBottom = '20px';

    const penaltyList = document.createElement('ul');
    penaltyList.style.textAlign = 'left';
    penaltyList.style.margin = '10px auto';
    penaltyList.style.width = '80%';

    Object.entries(this.activityState.penalties).forEach(([type, count]) => {
      if (count > 0) {
        const item = document.createElement('li');
        item.textContent = `${type}: ${count} × 10 points`;
        penaltyList.appendChild(item);
      }
    });

    details.appendChild(penaltyList);

    const restartBtn = document.createElement('button');
    restartBtn.textContent = 'Restart Activity';
    restartBtn.style.padding = '10px 20px';
    restartBtn.style.backgroundColor = '#4CAF50';
    restartBtn.style.color = 'white';
    restartBtn.style.border = 'none';
    restartBtn.style.borderRadius = '5px';
    restartBtn.style.cursor = 'pointer';
    restartBtn.style.fontSize = '1em';

    restartBtn.addEventListener('click', () => {
      document.body.removeChild(overlay);
      this.activityState = null;
    });

    overlay.appendChild(title);
    overlay.appendChild(scoreDisplay);
    overlay.appendChild(details);
    overlay.appendChild(restartBtn);

    document.body.appendChild(overlay);
  }
  readonly audio = new TrainAudio();
  // TTC 41: Blender vehicle models (optional GLBs; missing files keep the existing box/TR models).
  private vehicles = new Vehicles();

  constructor(container: HTMLElement, data: GameData) {
    // Check if we should start in activity mode (could be passed via data or URL)
    const urlParams = new URLSearchParams(window.location.search);
    const activityId = urlParams.get('activity');
    if (activityId) {
      this.loadAndStartActivity(activityId);
    }
    void this.loadVehicleModels();
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.75;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.track = new Track(data.line.track, data.profile);
    this.layouts = layoutStations(data.line.stations, data.stations);
    this.cameraRig = new CameraRig({ track: this.track, platforms: this.layouts });
    for (let i = 0; i < 5 && this.cameraRig.mode !== 'cab'; i++) this.cameraRig.next();
    const first = data.line.stations[0];
    // ESTIMATE: mode-specific consist lengths and line speeds
    this._mode = data.mode || 'subway';
    switch (this.mode) {
      case 'subway':
        this.lineSpeedKmh = LINE_SPEED_KMH; // Existing Line 1 values
        break;
      case 'lrt':
        this.lineSpeedKmh = 80; // ESTIMATE: max 80 km/h in tunnel, 60 on surface
        break;
      case 'streetcar':
        this.lineSpeedKmh = 70; // ESTIMATE: max 70 km/h, 25 km/h through special work
        break;
      case 'bus':
        this.lineSpeedKmh = 60; // ESTIMATE: max 60 km/h (city streets 50)
        break;
      default:
        this.lineSpeedKmh = LINE_SPEED_KMH;
    }
    const consistLengthM = this.mode === 'subway' ? CONSIST_LENGTH_M :
                          this.mode === 'lrt' ? 61 : // ESTIMATE: Line 5 Flexity Freedom 2-car about 61 m
                          this.mode === 'streetcar' ? 30.2 : // Wikipedia: Flexity Outlook 30.2 m
                          12.2; // ESTIMATE: bus length
    const start = Math.max(consistLengthM + 2, first?.platformEndM ?? first?.chainageM ?? 0);
    this.physics = new TrainPhysics(start);

    if (data.speed?.sections) {
      this.atc = new Atc(data.speed.sections);
    }

    this.substations = data.substations || null;

    // Photoreal 3D tiles
    this.photorealTiles = new PhotorealTiles(this);

    // Sky, sun and fog.
    const sky = new Sky();
    sky.scale.setScalar(20000);
    const phi = THREE.MathUtils.degToRad(90 - SUN_ELEVATION_DEG), theta = THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    const u = sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(this.sunDir);
    this.scene.add(sky);
    this.scene.fog = new THREE.FogExp2(0xb9c6d3, 0.00042);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -SHADOW_HALF_M; sc.right = sc.top = SHADOW_HALF_M; sc.near = 1; sc.far = 900;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.headlight.castShadow = false;
    this.scene.add(this.headlight, this.headlight.target);

    let world: WorldStats | undefined, scenery: SceneryStats | undefined;
    world = buildWorld(this.scene, this.track, this.layouts, data.speed?.sections);
    if (data.terrain) {
      this.terrain = new Terrain(data.terrain.index, data.terrain.bin, data.imagery, this.renderer.capabilities.getMaxAnisotropy());
      this.scene.add(this.terrain.group);
      // Far-field ground below the baked corridor so the horizon is not empty.
      const far = new THREE.Mesh(new THREE.PlaneGeometry(80000, 80000), new THREE.MeshStandardMaterial({ color: 0x5f6b55, roughness: 1 }));
      far.rotation.x = -Math.PI / 2;
      far.position.set(0, this.terrain.minHeight - 15, 0);
      this.scene.add(far);
      if (data.corridor) scenery = buildScenery(this.scene, data.corridor, this.terrain, this.track);
      const attr = document.getElementById('attribution');
      if (attr) attr.textContent = [
        'Terrain: NRCan HRDEM (OGL-Canada)',
        this.terrain.attribution ? 'Imagery: Ontario Imagery Web Map Service, Ontario MNR (OGL-Ontario)' : null,
        'Map data © OpenStreetMap contributors (ODbL)',
        'Station facts: Wikipedia (CC BY-SA)',
        this.photorealTiles?.isEnabled() ? 'Imagery ©2023 Google, Cesium ion' : null,
      ].filter(Boolean).join(' · ');
    }
    this.scene.add(this.train.group);
    if (this._mode === 'bus') this.setupBus();
    this.train.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // Initialize cab gauges
    try {
      this.cabGauges = new CabGauges('cab-gauges');
      this.cabGauges.setVisible(false); // Start hidden
    } catch (e) {
      console.warn('Cab gauges canvas not found, gauges disabled:', e);
      this.cabGauges = null;
    }

    this.debug = {
      frames: 0, headS: start, speedKmh: 0, lever: 0, stations: data.line.stations.length, trackLengthM: this.track.length,
      gradePct: 0, railElevM: 0, section: '', fps: 0, drawCalls: 0, triangles: 0, hiResTiles: 0, trainModel: 'boxes', world, scenery,
      photorealStatus: this.photorealTiles?.getStatus() || 'off',
    };
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', () => this.audio.start(), { once: true });
    window.addEventListener('pointerdown', () => this.audio.start(), { once: true });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyM') {
        this.audio.started = true;
        this.audio.muted = !this.audio.muted;
      } else if (e.code === 'KeyG' && this._mode && ['streetcar', 'lrt'].includes(this._mode)) {
        // Manual gong warning
        this.audio.gong(1);
      } else if (e.code === 'KeyA') {
        // Test activity mode - start the first activity
        if (ACTIVITIES.length > 0) {
          this.loadAndStartActivity(ACTIVITIES[0].id);
        }
      } else if (e.code === 'KeyG') {
        // Toggle cab gauges visibility
        if (this.cabGauges) {
          this.cabGauges.setVisible(!this.cabGauges['visible']);
        }
      } else if (e.code === 'KeyT') {
        // Toggle track monitor visibility
        this.trackMonitorVisible = !this.trackMonitorVisible;
        this.updateTrackMonitor();
      }
      // TTC TS3b: keys 1-5 pick a camera mode
      const camIdx = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code);
      if (camIdx >= 0) {
        const want: CameraMode[] = ['cab', 'chase', 'platform', 'passenger', 'free'];
        for (let i = 0; i < 5 && this.cameraRig.mode !== want[camIdx]; i++) this.cameraRig.next();
        this.setCameraMode(this.cameraRig.mode);
      }
      // TTC TS5b: P cycles weather (W is the power lever)
      if (e.code === 'KeyP') this.cycleWeather();
      // TTC 13: doors
      if (e.code === 'KeyO') this.doorOpenReq = true;
      if (e.code === 'KeyK') this.doorCloseReq = true;
      // TTC 90: H toggles help
      if (e.code === 'KeyH') this.toggleHelp();
      // TTC 34: Shift+M opens the route menu (plain M stays mute, used by the smoke test)
      if (e.code === 'KeyM' && e.shiftKey) void this.openRouteMenu();
    });
    window.setTimeout(() => this.setHelpVisible(false), 10000);
    this.resize();
  }

  /** Debug/test hook: put the head of the train at chainage s, stopped. */
  teleport(s: number): void {
    const st = this.physics.state;
    // Use mode-specific consist length for teleport offset
    const offset = this._mode === 'subway' ? CONSIST_LENGTH_M :
                  this._mode === 'lrt' ? 61 :
                  this._mode === 'streetcar' ? 30.2 : 12.2;
    st.s = Math.max(offset + 2, Math.min(this.track.length, s));
    st.v = 0; st.aCmd = 0;
    this.physics.lever = this.input.lever = 0;
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  start(): void {
    const loop = (now: number) => {
      this.frame(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** TTC 41: reads ?car= and ?livery=, loads the model set for this mode. Line 1 keeps its TR models. */
  private async loadVehicleModels(): Promise<void> {
    try {
      const q = new URLSearchParams(location.search);
      const car = (q.get('car') ?? '').toLowerCase();
      const livery = q.get('livery') === 'grt' ? 'grt' : 'ttc';
      const mode = this._mode;
      let choice: 'flexity' | 'clrv' | 'alrv' | 'pcc' | 'flexity_freedom' | 'citadis_spirit' | 'tr' | 't1' | 'nova_lfs' | 'xcelsior' | 'artic';
      switch (mode) {
        case 'streetcar': choice = car === 'clrv' || car === 'alrv' || car === 'pcc' ? car : 'flexity'; break;
        case 'lrt': choice = car === 'citadis_spirit' || car === 'citadis' ? 'citadis_spirit' : 'flexity_freedom'; break;
        case 'subway': choice = car === 't1' ? 't1' : 'tr'; break;
        default: choice = car === 'xcelsior' || car === 'artic' ? car : 'nova_lfs'; break;
      }
      // Vehicles.load types choice as keyof VehicleChoice, but switches on the car names at runtime.
      await this.vehicles.load(mode, choice as unknown as Parameters<Vehicles['load']>[1]);
      this.vehicles.setLivery(livery);
    } catch {
      // Missing or unreadable model files: keep the existing models.
    }
  }

  private nextStation(headS: number): StationLayout | undefined {
    return this.layouts.find((l) => l.s1 > headS - STOP_TOLERANCE_M);
  }

  frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.input.update(dt);
    if (this.input.consumeCameraToggle()) {
      this.setCameraMode(this.cameraRig.next());
    }
    // TTC 26: gamepad X / LB / View act like O / K / M
    if (this.input.consumeDoorsOpen()) this.doorOpenReq = true;
    if (this.input.consumeDoorsClose()) this.doorCloseReq = true;
    if (this.input.consumeMute()) {
      this.audio.started = true;
      this.audio.muted = !this.audio.muted;
      this.busAudio?.setMuted(this.audio.muted);
    }
    this.updateDoors(dt);
    // Check for photoreal mode toggle (could be bound to a key or UI)
    // Photoreal toggle is not yet implemented in Input class, skip for now
    // if (this.input.consumePhotorealToggle()) {
    //   this.photorealMode = !this.photorealMode;
    //   this.updatePhotorealVisibility();
    // }
    this.physics.lever = this.input.lever;
    // TTC 13: traction interlock while doors are not closed and locked
    if (!this.doors.tractionAllowed) this.physics.lever = Math.min(this.physics.lever, 0);
    this.physics.emergency = this.input.emergency;
    this.acc += dt;
    while (this.acc >= FIXED_DT) {
      // Grade under the middle of the consist (ESTIMATE: single-point mass model).
      this.physics.grade = this.track.gradeAt(this.physics.state.s - CONSIST_LENGTH_M / 2);

      // Compute traction power for voltage sag calculation
      const st = this.physics.state;
      const tractionForce = Math.max(0, this.physics.lever) * tractionLimit(st.v);
      const tractionW = tractionForce * st.v;

      // Sample power to get voltage and traction scale
      if (this.substations) {
        const powerSample = samplePower({
          s: st.s - CONSIST_LENGTH_M / 2, // Middle of consist
          tractionW: tractionW,
          sites: this.substations
        });
        this.physics.powerScale = powerSample.tractionScale;
        this.debug.power = powerSample;
      }

      // TTC TS5b: weather adhesion on open/bridge sections, traction only (powerScale).
      {
        const wx = this.weather.getSectionWeatherEffects(this.track.classAt(this.physics.state.s));
        if (this.substations) this.physics.powerScale *= wx.adhesionFactor;
        else this.physics.powerScale = wx.adhesionFactor;
      }
      this.physics.step(FIXED_DT);
      this.acc -= FIXED_DT;
    }
    // ATC update
    if (this.atc) {
      const atcState = this.atc.update(this.physics.state.s, kmh(this.physics.state.v));
      if (atcState.penalty) {
        this.physics.emergency = true;
      } else {
        this.atc.releasePenalty();
      }
    }
    const st = this.physics.state;
    if (st.s >= this.track.length) { st.s = this.track.length; st.v = 0; st.aCmd = 0; }
    if (this.bus && st.v > 60 / 3.6) st.v = 60 / 3.6; // TTC 40: bus max 60 km/h (ESTIMATE)

    if (this.bus) this.updateBus(st.s, dt);
    else this.train.place(this.track, st.s);
    this.updateCamera(st.s);
    this.updateLights(st.s);
    this.updateWeatherVisuals(st.s);
    this.imageryT += dt;
    if (this.terrain && this.imageryT > 0.5) { this.imageryT = 0; this.terrain.updateImagery(this.camera.position); }

    // Update cab gauges if visible and in cab view
    if (this.cabGauges && this.cabView) {
      const st = this.physics.state;
      this.cabGauges.update({
        speedMs: st.v,
        lever: this.physics.lever,
        emergency: this.physics.emergency,
        powerScale: this.physics.powerScale || 1,
        doorsOpen: this.doors.phase !== 'closed',
      });
    }

    // Update audio
    const currentSpeed = this.physics.state.v;
    const inTunnel = this.track.classAt(this.physics.state.s) === 'tunnel';

    // Auto-gong when starting from stop in streetcar/lrt modes
    if (this._mode && ['streetcar', 'lrt'].includes(this._mode)) {
      if (currentSpeed > 0.5 && this.lastSpeed <= 0.5) {
        this.audio.gong(2); // Two strikes when departing
      }
    }

    // Approximate curvature for flange squeal (streetcar mode only)
    let radius = Infinity;
    if (this._mode === 'streetcar') {
      const p1 = this.track.poseAt(this.physics.state.s);
      const p2 = this.track.poseAt(this.physics.state.s + 5); // 5m ahead
      const p3 = this.track.poseAt(this.physics.state.s - 5); // 5m behind

      // Simple curvature approximation using tangent vectors
      const dx1 = p2.x - p1.x;
      const dy1 = p2.y - p1.y;
      const dz1 = p2.z - p1.z;

      const dx2 = p3.x - p1.x;
      const dy2 = p3.y - p1.y;
      const dz2 = p3.z - p1.z;

      // Cross product magnitude gives a measure of curvature
      const crossX = dy1 * dz2 - dz1 * dy2;
      const crossY = dz1 * dx2 - dx1 * dz2;
      const crossZ = dx1 * dy2 - dy1 * dx2;
      const crossMag = Math.sqrt(crossX * crossX + crossY * crossY + crossZ * crossZ);

      // Normalize by distance (5m) to get curvature estimate
      if (crossMag > 0.01) { // Avoid division by very small numbers
        radius = 25 / crossMag; // ESTIMATE: scaling factor
      }
    }

    // For streetcar mode, pass curvature radius for flange squeal
    const squealRadius = this._mode === 'streetcar' ? radius : Infinity;
    this.audio.update(currentSpeed, this.physics.lever, inTunnel, dt);
    this.lastSpeed = currentSpeed;

    // Update photoreal tiles if enabled
    if (this.photorealTiles?.isEnabled()) {
      // In a real implementation, we would update the photoreal tiles here
      // For now, just ensure they're ready to render
    }
    this.renderer.render(this.scene, this.camera);
    this.updateHud();

    this.fpsT += dt; this.fpsN++;
    if (this.fpsT >= 1) { this.debug.fps = this.fpsN / this.fpsT; this.fpsT = 0; this.fpsN = 0; }
    const info = this.renderer.info.render;
    Object.assign(this.debug, {
      frames: this.debug.frames + 1, headS: st.s, speedKmh: kmh(st.v), lever: this.physics.lever,
      gradePct: this.track.gradeAt(st.s) * 100, railElevM: this.track.railAt(st.s), section: this.track.constructionAt(st.s),
      drawCalls: info.calls, triangles: info.triangles, hiResTiles: this.terrain?.hiResLoaded ?? 0,
      trainModel: this.train.model,
      atc: this.atc ? this.atc.update(this.physics.state.s, kmh(this.physics.state.v)) : undefined,
      audio: { started: this.audio.started, muted: this.audio.muted },
    });
    this.debug.doors = this.doors.phase + (this.doors.locked ? ' locked' : '');
    this.debug.camera = this.cameraMode;
    this.debug.weather = ['clear', 'rain', 'snow'][this.weatherPreset];

  }

  private bobLastT = 0;
  private bobLastV = 0;
  private lastExposureT = 0;

  private updateLights(headS: number): void {
    // TTC 91: exposure lerps toward 1.4 in tunnels, 1.0 outside, time constant 1.5 s (ESTIMATE).
    {
      const tNow = performance.now();
      const dtE = this.lastExposureT ? Math.min(0.1, (tNow - this.lastExposureT) / 1000) : 0;
      this.lastExposureT = tNow;
      const target = this.track.classAt(headS) === 'tunnel' ? 1.4 : 1.0;
      const k = 1 - Math.exp(-dtE / 1.5);
      this.renderer.toneMappingExposure += (target - this.renderer.toneMappingExposure) * k;
    }
    const cam = this.camera.position;
    this.sun.position.copy(cam).addScaledVector(this.sunDir, 400);
    this.sun.target.position.copy(cam);
    const p = this.track.poseAt(headS + 0.5), a = this.track.poseAt(headS + 60);
    this.headlight.position.set(p.x, p.y + 1.4, p.z);
    this.headlight.target.position.set(a.x, a.y, a.z); // TTC 91: target 60 m ahead at rail height
    // Inside tunnels, sky light is mostly blocked: dim the hemisphere fill.
    const inTunnel = this.track.classAt(headS) === 'tunnel' && this.cabView;
    let hemiTarget = inTunnel ? 0.3 : 0.9;
    if (this.night && this.track.classAt(headS) !== 'tunnel') {
      const lt = this.weather.getLighting();
      hemiTarget = 0.9 * Math.max(0.15, lt.ambient[1] / 0.4);
      this.sun.intensity += (2.6 * Math.max(0.1, lt.directional[1]) - this.sun.intensity) * 0.05;
    }
    this.hemi.intensity += (hemiTarget - this.hemi.intensity) * 0.05;
    // Headlights only matter underground; outdoors they would just paint a hot spot on the ballast.
    this.headlight.intensity += ((this.track.classAt(headS) === 'tunnel' ? 120 : 0) - this.headlight.intensity) * 0.05;
  }

  private updateCamera(headS: number): void {
    const p = this.track.poseAt(this.cabView && this.cameraMode === 'cab' ? headS + 0.45 : (this.cabView && this.cameraMode === 'chase' ? headS - 0.8 : headS + 0.4));
    if (this.cameraMode !== 'cab' && this.cameraMode !== 'chase') {
      this.cameraRig.updateCamera(this.camera, headS);
      if (this.cabGauges) this.cabGauges.setVisible(false);
      return;
    }
    if (this.cabView) {
      // ESTIMATE: driver eye height ~2.6 m above rail, 0.5 m left of centre, 0.8 m behind the nose (TTC 91).
      const lat = -0.5;
      // TTC 91: subtle head-bob, ±2 cm vertical, driven by |dv/dt| and speed; off when stopped.
      const bobT = performance.now() / 1000;
      const vNow = this.physics.state.v;
      const bdt = Math.max(1e-3, (performance.now() - this.bobLastT) / 1000);
      const acc = this.bobLastT ? Math.abs(vNow - this.bobLastV) / bdt : 0;
      this.bobLastT = performance.now(); this.bobLastV = vNow;
      const bobAmp = vNow < 0.1 ? 0 : 0.02 * Math.min(1, vNow / 15) * Math.min(1, 0.3 + acc / 1.2);
      const bob = bobAmp * Math.sin(bobT * (6 + vNow * 0.4));
      this.camera.position.set(p.x - p.tz * lat, p.y + 2.15 + bob, p.z + p.tx * lat);
      const ahead = this.track.poseAt(headS + 60);
      this.camera.lookAt(ahead.x - ahead.tz * lat * 0.3, ahead.y + 1.8, ahead.z + ahead.tx * lat * 0.3);

      // Show cab gauges when in cab view
      if (this.cabGauges) {
        this.cabGauges.setVisible(true);
      }
    } else {
      // Use mode-specific consist length for external camera view
      const offset = this._mode === 'subway' ? CONSIST_LENGTH_M :
                    this._mode === 'lrt' ? 61 :
                    this._mode === 'streetcar' ? 30.2 : 12.2;
      const back = this.track.poseAt(headS - offset - 25);
      this.camera.position.set(back.x - back.tz * 14, back.y + 22, back.z + back.tx * 14);
      const mid = this.track.poseAt(headS - offset / 2);
      this.camera.lookAt(mid.x, mid.y + 1.5, mid.z);

      // Hide cab gauges when not in cab view
      if (this.cabGauges) {
        this.cabGauges.setVisible(false);
      }
    }
  }

  private updateHud(): void {
    const st = this.physics.state;
    const v = kmh(st.v);
    const spd = document.getElementById('spd');
    const lines = document.getElementById('hud-lines');
    const panel = document.getElementById('station-info');
    if (!spd || !lines) return;
    spd.textContent = v.toFixed(0);
    spd.className = v > LINE_SPEED_KMH + 0.5 ? 'bad' : '';
    const lever = this.physics.lever;
    const leverTxt = this.physics.emergency ? 'EMERGENCY' : lever > 0.01 ? `Power ${(lever * 100).toFixed(0)}%` : lever < -0.01 ? `Brake ${(-lever * 100).toFixed(0)}%` : 'Coast';

    // Get next station - for streetcar/bus modes, every stop is a stop
    const ns = this.nextStation(st.s);
    let stationTxt = 'End of line';
    let d = Infinity;
    let atcTxt = '';

    // For streetcar and bus modes, show stop service info
    if (this._mode && ['streetcar', 'bus'].includes(this._mode)) {
      if (ns) {
        d = ns.s1 - st.s;
        stationTxt = `Next: ${ns.st.name}  ${d >= 0 ? d.toFixed(0) + ' m' : 'overrun ' + (-d).toFixed(1) + ' m'}`;
        if (st.v === 0 && Math.abs(d) <= STOP_TOLERANCE_M) {
          stationTxt = `Stopped at ${ns.st.name} (${d >= 0 ? d.toFixed(1) + ' m short' : (-d).toFixed(1) + ' m over'})`;
        }
      }
    } else {
      // Subway/LRT modes keep original station logic
      if (ns) {
        d = ns.s1 - st.s;
        stationTxt = `Next: ${ns.st.name}  ${d >= 0 ? d.toFixed(0) + ' m' : 'overrun ' + (-d).toFixed(1) + ' m'}`;
        if (st.v === 0 && Math.abs(d) <= STOP_TOLERANCE_M) {
          stationTxt = `Stopped at ${ns.st.name} (${d >= 0 ? d.toFixed(1) + ' m short' : (-d).toFixed(1) + ' m over'})`;
        }
      }
    }
    if (this.atc) {
      const atcState = this.atc.update(st.s, v);
      if (atcState.targetKmh > 0) {
        const dist = atcState.targetS - st.s;
        atcTxt = `ATC ${atcState.limitKmh} → ${atcState.targetKmh} in ${dist.toFixed(0)} m`;
      } else {
        atcTxt = `ATC ${atcState.limitKmh}`;
      }
    }
    if (ns) {
      d = ns.s1 - st.s;
      stationTxt = `Next: ${ns.st.name}  ${d >= 0 ? d.toFixed(0) + ' m' : 'overrun ' + (-d).toFixed(1) + ' m'}`;
      if (st.v === 0 && Math.abs(d) <= STOP_TOLERANCE_M) stationTxt = `Stopped at ${ns.st.name} (${d >= 0 ? d.toFixed(1) + ' m short' : (-d).toFixed(1) + ' m over'})`;
    }
    const g = this.track.gradeAt(st.s);
    const gradeTxt = `Grade ${g >= 0 ? '+' : ''}${(g * 100).toFixed(1)}% (${(g * 1000).toFixed(0)}‰) ${g > 0.002 ? '▲' : g < -0.002 ? '▼' : '—'}`;
    const powerTxt = this.debug.power
      ? `${this.debug.power.volts.toFixed(0)} V · ${this.debug.power.amps.toFixed(1)} kA · ${this.debug.power.band} ${this.debug.power.regenShare ? `regen ${(this.debug.power.regenShare * 100).toFixed(0)}%` : ''}`
      : 'Power: not available';
    const photorealTxt = this.photorealMode ? `Photoreal: ${this.debug.photorealStatus || 'loading'}` : 'Photoreal: off';
    const audioTxt = this.audio.muted ? 'Sound: off' : 'Sound: on';

    // Activity status for HUD
    let activityStatus = '';
    if (this.activityState) {
      if (this.activityState.completed) {
        activityStatus = 'Activity completed!';
      } else if (this.activityState.started) {
        const penalties = Object.values(this.activityState.penalties).reduce((sum, p) => sum + p, 0);
        activityStatus = `Activity: ${penalties} penalties`;
      } else {
        activityStatus = 'Press A to start activity mode';
      }
    }

    // Activity mode HUD updates
    let activityTxt = '';
    if (this.activityState && this.activityState.started) {
      const currentStop = this.activityState.scheduledStops[this.activityState.currentStopIndex];
      if (currentStop) {
        const scheduledArrive = this.parseTime(currentStop.arriveTime);
        activityTxt = `Next: ${currentStop.stationId} at ${scheduledArrive.hours.toString().padStart(2, '0')}:${scheduledArrive.minutes.toString().padStart(2, '0')}`;
      }
    }

    const hudRows = [
      `Limit ${this.lineSpeedKmh} km/h (estimate)`,
      atcTxt,
      `Controller: ${leverTxt}`,
      `Accel ${st.aNet.toFixed(2)} m/s²`,
      gradeTxt,
      `${this.track.constructionAt(st.s)} · rail ${this.track.railAt(st.s).toFixed(1)} m`,
      powerTxt,
      stationTxt,
      activityTxt || '',
      activityStatus,
      `Chainage ${(st.s / 1000).toFixed(3)} / ${(this.track.length / 1000).toFixed(2)} km`,
      photorealTxt,
      audioTxt,
      `Weather: ${['clear', 'rain', 'snow'][this.weatherPreset]}${this.night ? ' · night' : ''} (P)`,
    ];
    // TTC 90: fixed rows by id
    const setRow = (id: string, text: string) => { const el = document.getElementById(id); if (el && el.textContent !== text) el.textContent = text; };
    setRow('hud-atc', atcTxt || `Limit ${this.lineSpeedKmh} km/h`);
    // The row labels already say NEXT / GRADE, so drop the repeated prefix from the value.
    setRow('hud-next', stationTxt.replace(/^Next:\s*/, ''));
    setRow('hud-grade', gradeTxt.replace(/^Grade\s*/, ''));
    setRow('hud-section', `${this.track.constructionAt(st.s)} · rail ${this.track.railAt(st.s).toFixed(1)} m`);
    setRow('hud-power', `${leverTxt} · ${powerTxt}`);
    lines.textContent = hudRows.join('\n');
    if (panel) {
      const inf = ns?.info;
      if (ns && d < STATION_INFO_RANGE_M && d > -STOP_TOLERANCE_M - 1) {
        const lv = inf?.levels ? `${inf.levels.value}` : '—';
        panel.textContent = [
          ns.st.name,
          inf?.opened ? `Opened ${inf.opened}` : null,
          inf?.platformType ? `Platforms: ${inf.platformType}` : null,
          inf?.structure ? `Station: ${inf.structure}` : null,
          `Levels: ${lv}`,
          inf?.neighbourhood ? `Area: ${inf.neighbourhood}` : null,
          inf?.wikipedia ? `Source: Wikipedia, “${inf.wikipedia.title.replace(/_/g, ' ')}”` : null,
        ].filter(Boolean).join('\n');
        panel.style.display = 'block';
      } else panel.style.display = 'none';
    }

    // ATC warning/penalty indicators
    if (this.atc) {
      const atcState = this.atc.update(st.s, v);
      spd.className = atcState.penalty ? 'bad' : atcState.warn ? 'warn' : '';
    }

    // Activity mode updates
    this.updateActivityMode(st.s, st.v);

    // Update photoreal tiles status in debug info
    if (this.photorealTiles) {
      this.debug.photorealStatus = this.photorealTiles.getStatus();
    }

    // Update track monitor every frame
    this.updateTrackMonitor();
  }

  private updateTrackMonitor(): void {
    const st = this.physics.state;
    const v = kmh(st.v);
    const ns = this.nextStation(st.s);

    // Create or update track monitor element
    let monitor = document.getElementById('track-monitor');
    if (!monitor) {
      monitor = document.createElement('div');
      monitor.id = 'track-monitor';
      monitor.style.position = 'absolute';
      monitor.style.top = '10px';
      monitor.style.right = '10px';
      monitor.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
      monitor.style.color = 'white';
      monitor.style.padding = '10px';
      monitor.style.borderRadius = '5px';
      monitor.style.fontFamily = 'Arial, sans-serif';
      monitor.style.fontSize = '12px';
      monitor.style.zIndex = '1000';
      monitor.style.display = 'none';
      document.body.appendChild(monitor);
    }

    // Update content with additional track information
    const lines = [
      `Track Monitor`,
      `Position: ${(st.s / 1000).toFixed(3)} km / ${(this.track.length / 1000).toFixed(2)} km`,
      `Speed: ${v.toFixed(0)} km/h (Limit: ${this.lineSpeedKmh} km/h)`,
      `Accel: ${st.aNet.toFixed(2)} m/s²`,
      `Grade: ${(this.track.gradeAt(st.s) * 100).toFixed(1)}%`,
      `Rail Elev: ${this.track.railAt(st.s).toFixed(1)} m`,
      `Section: ${this.track.constructionAt(st.s)}`,
      `Next Station: ${ns ? ns.st.name : 'End of line'}`,
      `Distance to Next: ${ns ? (ns.s1 - st.s).toFixed(0) + ' m' : 'N/A'}`
    ];

    monitor.textContent = lines.join('\n');
    monitor.style.display = this.trackMonitorVisible ? 'block' : 'none';
  }

  private updateActivityMode(headS: number, speed: number): void {
    if (!this.activityState) return;

    // Check for overspeed penalties
    const currentLimit = this.atc?.update(headS, kmh(speed))?.limitKmh || this.lineSpeedKmh;
    if (kmh(speed) > currentLimit + 0.5) {
      this.activityState.penalties.overspeed++;
    }

    // Check for hard braking penalties
    const st = this.physics.state;
    if (st.aNet < -2.5 && kmh(speed) > 10) { // Hard braking below -2.5 m/s² at speeds above 10 km/h
      this.activityState.penalties.hardBraking++;
    }

    // Check for station stops
    const ns = this.nextStation(headS);
    if (ns && !this.activityState.started) {
      // First stop - activity starts here
      this.activityState.started = true;
    }

    if (this.activityState.started && ns && this.activityState.currentStopIndex < this.activityState.scheduledStops.length) {
      const scheduledStop = this.activityState.scheduledStops[this.activityState.currentStopIndex];
      const isAtStop = Math.abs(ns.s1 - headS) <= STOP_TOLERANCE_M;

      if (isAtStop && st.v === 0) {
        // Check if we arrived on time
        const now = new Date();
        const scheduledArrive = this.parseTime(scheduledStop.arriveTime);
        const scheduledDepart = this.parseTime(scheduledStop.departTime);

        // ESTIMATE: Simple time comparison (no date context)
        const arriveTime = now.getHours() * 60 + now.getMinutes();
        const scheduledArriveMin = scheduledArrive.hours * 60 + scheduledArrive.minutes;
        const scheduledDepartMin = scheduledDepart.hours * 60 + scheduledDepart.minutes;

        // Check for missed stop (arrived too late)
        if (arriveTime > scheduledArriveMin + 2) { // More than 2 minutes late
          this.activityState.penalties.missedStops++;
        }

        // Check for early departure
        if (arriveTime < scheduledDepartMin - scheduledStop.dwellMinutes) {
          this.activityState.penalties.earlyDepartures++;
        }

        // Move to next stop
        this.activityState.currentStopIndex++;

        // Check if this is the final stop
        if (scheduledStop.isTerminus) {
          this.endActivity();
        }
      }
    }
  }

  private parseTime(timeStr: string): { hours: number; minutes: number } {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return { hours, minutes };
  }

  private updatePhotorealVisibility(): void {
    // ESTIMATE: In a real implementation, we would hide fake buildings and terrain
    // For now, just ensure the debug status reflects the mode
    if (this.photorealMode) {
      console.log('Photoreal mode enabled - would hide fake buildings and terrain');
    } else {
      console.log('Photoreal mode disabled - showing fake buildings and terrain');
    }
  }

  // ---------------- TTC TS3b camera modes ----------------
  private setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cabView = mode === 'cab';
    if (!this.cameraLabel) {
      const el = document.createElement('div');
      el.id = 'camera-mode';
      el.style.cssText = 'position:absolute;left:50%;top:14px;transform:translateX(-50%);padding:6px 14px;background:rgba(10,12,16,.8);color:#eef3f8;border-radius:6px;font:600 15px system-ui,sans-serif;pointer-events:none;display:none;z-index:20;';
      document.body.appendChild(el);
      this.cameraLabel = el;
    }
    const names: Record<CameraMode, string> = { cab: 'Cab camera', chase: 'Chase camera', platform: 'Platform camera', passenger: 'Passenger camera', free: 'Free camera' };
    this.cameraLabel.textContent = `${names[mode]}  (C or 1-5)`;
    this.cameraLabel.style.display = 'block';
    window.clearTimeout(this.cameraLabelTimer);
    this.cameraLabelTimer = window.setTimeout(() => { if (this.cameraLabel) this.cameraLabel.style.display = 'none'; }, 2000);
  }

  // ---------------- TTC TS5b weather ----------------
  private cycleWeather(): void {
    this.weatherPreset = (this.weatherPreset + 1) % 3;
    if (this.weatherPreset === 0) this.weather.setWeather(0, 0);
    else if (this.weatherPreset === 1) this.weather.setWeather(0.8, 0);
    else this.weather.setWeather(0, 0.8);
  }

  /** Night from the menu toggle (localStorage) or ?night=1. */
  setNight(on: boolean): void {
    this.night = on;
    this.weather.setTimeOfDay(on ? 0 : 0.5);
  }

  private updateWeatherVisuals(headS: number): void {
    const section = this.track.classAt(headS);
    const fog = this.scene.fog;
    if (fog && fog instanceof THREE.FogExp2) {
      if (section !== 'tunnel' && this.weatherPreset !== 0) {
        const fx = this.weather.getSectionWeatherEffects(section);
        fog.density = 1.9 / Math.max(20, fx.fogDistance); // ESTIMATE: density ~ 1.9 / visibility
      } else {
        fog.density = 0.00042; // default, unchanged in clear weather and tunnels
      }
    }
  }

  // ---------------- TTC 13 doors ----------------
  private consistLength(): number {
    return this._mode === 'subway' ? CONSIST_LENGTH_M : this._mode === 'lrt' ? 61 : this._mode === 'streetcar' ? 30.2 : BUS_LENGTH_M;
  }

  private canOpenDoors(): boolean {
    const st = this.physics.state;
    const len = this.consistLength();
    if (st.v >= 0.1) return false;
    return this.layouts.some((l) => st.s - len >= l.s0 - 2 && st.s <= l.s1 + 2);
  }

  private updateDoors(dt: number): void {
    if (this.doorOpenReq) {
      this.doorOpenReq = false;
      if (this.doors.requestOpen(this.canOpenDoors()) && this.bus) { this.bus.requestDoorsOpen(); this.busAudio?.doorBeep(); }
    }
    if (this.doorCloseReq) {
      this.doorCloseReq = false;
      const wasOpen = this.doors.phase === 'open' || this.doors.phase === 'opening';
      this.doors.requestClose();
      if (wasOpen && this.bus) { this.bus.requestDoorsClose(); this.busAudio?.doorBeep(); }
    }
    const before = this.doorPhaseSeen;
    const events = this.doors.update(dt);
    const after = this.doors.phase;
    this.doorPhaseSeen = after;
    if (!this.bus) {
      // DoorCycle adds t before testing t === 0, so detect chime moments from phase changes.
      if (events.includes('open-chime') || (before === 'closed' && after === 'opening')) this.audio.chime('open');
      if (events.includes('close-chime') || (before !== 'closing' && after === 'closing')) this.audio.chime('close');
      if (events.includes('close-seated')) this.audio.thud();
    }
    if (events.includes('close-locked')) this.input.rumble('doors');
    const el = document.getElementById('doors');
    if (el) {
      const txt = after === 'open' || after === 'opening' ? 'DOORS OPEN' : after === 'closing' ? 'DOORS CLOSING' : '';
      if (el.textContent !== txt) el.textContent = txt;
    }
  }

  // ---------------- TTC 40 bus mode ----------------
  private setupBus(): void {
    this.bus = new BusBody();
    this.busAudio = new BusAudio();
    this.scene.add(this.bus.group);
    this.train.group.visible = false;
    // No rails or third rail in bus mode: hide rail-coloured meshes built by the world.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if ((o as THREE.Mesh).isMesh && m && !Array.isArray(m) && m.color && m.color.getHex() === 0x9ea3a8 && m.metalness === 0.85) o.visible = false;
    });
    const startBus = () => this.busAudio?.start();
    window.addEventListener('keydown', startBus, { once: true });
    window.addEventListener('pointerdown', startBus, { once: true });
  }

  private updateBus(headS: number, dt: number): void {
    if (!this.bus) return;
    // Bus motion limits (ESTIMATE): cap traction and braking through the shared lever model.
    this.bus.place(this.track, headS);
    const st = this.physics.state;
    const atStop = st.v < 0.1 && this.layouts.some((l) => headS >= l.s0 - 2 && headS <= l.s1 + 15);
    this.bus.update(dt, atStop || this.bus.kneeling && st.v < 0.1);
    this.busWasAtStop = atStop;
    if (this.busAudio) {
      this.busAudio.setMuted(this.audio.muted);
      this.busAudio.update(st.v, this.physics.lever);
    }
  }

  // ---------------- TTC 90 help ----------------
  private setHelpVisible(v: boolean): void {
    const help = document.getElementById('help');
    if (help) help.style.display = v ? '' : 'none';
  }

  private toggleHelp(): void {
    const help = document.getElementById('help');
    if (!help) return;
    window.clearTimeout(this.helpTimer);
    this.setHelpVisible(help.style.display === 'none');
  }

  // ---------------- TTC 34 route menu ----------------
  private async openRouteMenu(): Promise<void> {
    if (document.getElementById('route-menu')) return;
    const pick = await showMenu(await loadRouteIndex());
    if (!pick) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('menu');
    if (pick.short === '1') url.searchParams.delete('route');
    else url.searchParams.set('route', pick.short);
    if (pick.dir) url.searchParams.set('dir', String(pick.dir));
    url.searchParams.set('night', isNightPicked() ? '1' : '0');
    window.location.href = url.toString();
  }
}
