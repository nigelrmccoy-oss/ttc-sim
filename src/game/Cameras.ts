import * as THREE from 'three';
import { Track } from './Track';
import type { StationLayout } from './World';

export type CameraMode = 'cab' | 'chase' | 'platform' | 'passenger' | 'free';

export interface CameraRigOptions {
  track: Track;
  trainLengthM?: number;
  carSpacingM?: number;
  platforms?: StationLayout[];
}

export class CameraRig {
  private readonly track: Track;
  private readonly platforms: StationLayout[];
  private readonly trainLengthM: number;
  private readonly carSpacingM: number;
  private currentMode: CameraMode = 'chase';
  private freeOrbitTarget: THREE.Vector3 | null = null;
  private freeOrbitDistance: number = 10;
  private freeOrbitPolarAngle: number = Math.PI / 4;
  private freeOrbitAzimuthalAngle: number = Math.PI;

  constructor(options: CameraRigOptions) {
    this.track = options.track;
    this.platforms = options.platforms ?? [];
    this.trainLengthM = options.trainLengthM ?? 50;
    this.carSpacingM = options.carSpacingM ?? 25;
  }

  get mode(): CameraMode {
    return this.currentMode;
  }

  next(): CameraMode {
    const modes: CameraMode[] = ['cab', 'chase', 'platform', 'passenger', 'free'];
    const currentIndex = modes.indexOf(this.currentMode);
    const nextIndex = (currentIndex + 1) % modes.length;
    this.currentMode = modes[nextIndex];
    return this.currentMode;
  }

  updateCamera(camera: THREE.PerspectiveCamera, trainPositionM: number): void {
    switch (this.currentMode) {
      case 'cab':
        this.updateCabView(camera, trainPositionM);
        break;
      case 'chase':
        this.updateChaseView(camera, trainPositionM);
        break;
      case 'platform':
        this.updatePlatformView(camera, trainPositionM);
        break;
      case 'passenger':
        this.updatePassengerView(camera, trainPositionM);
        break;
      case 'free':
        this.updateFreeOrbitView(camera, trainPositionM);
        break;
    }
  }

  setFreeOrbitTarget(target: THREE.Vector3 | null): void {
    this.freeOrbitTarget = target;
  }

  setFreeOrbitDistance(distance: number): void {
    this.freeOrbitDistance = Math.max(1, distance);
  }

  private updateCabView(camera: THREE.PerspectiveCamera, trainPositionM: number): void {
    const pose = this.track.poseAt(trainPositionM);
    // Position camera slightly behind the front of the train
    const offsetM = -2;
    const cabPose = this.track.poseAt(trainPositionM + offsetM);

    camera.position.set(
      cabPose.x,
      cabPose.y + 1.5, // Eye level in cab
      cabPose.z
    );

    // Look forward along the track
    camera.lookAt(
      cabPose.x + cabPose.tx * 20,
      cabPose.y + 1.5,
      cabPose.z + cabPose.tz * 20
    );
  }

  private updateChaseView(camera: THREE.PerspectiveCamera, trainPositionM: number): void {
    const pose = this.track.poseAt(trainPositionM);
    // Position camera behind and above the train
    const offsetM = -15;
    const chasePose = this.track.poseAt(trainPositionM + offsetM);

    camera.position.set(
      chasePose.x,
      chasePose.y + 5, // Above the train
      chasePose.z
    );

    // Look at the middle of the train
    const lookAtM = trainPositionM + this.trainLengthM / 2;
    const lookAtPose = this.track.poseAt(lookAtM);
    camera.lookAt(
      lookAtPose.x,
      lookAtPose.y + 1,
      lookAtPose.z
    );
  }

  private updatePlatformView(camera: THREE.PerspectiveCamera, trainPositionM: number): void {
    const station = this.platformFor(trainPositionM);
    if (!station) {
      this.updateChaseView(camera, trainPositionM);
      return;
    }

    // Stand on the platform, a few metres back from the edge, and look at the train
    // when it is at or approaching this station. Otherwise look along the platform.
    const sgn = station.side === 'left' ? -1 : 1;
    const lat = sgn * 4.2;
    const trainNear = trainPositionM >= station.s0 - 180 && trainPositionM <= station.s1 + 250;
    const standS = trainNear
      ? Math.min(station.s1 - 4, Math.max(station.s0 + 4, trainPositionM - 18))
      : station.s0 + 8;
    const stand = this.track.poseAt(standS);
    camera.position.set(
      stand.x - stand.tz * lat,
      stand.y + 1.05 + 1.6,
      stand.z + stand.tx * lat
    );

    const lookS = trainNear ? trainPositionM + 8 : (station.s0 + station.s1) / 2;
    const look = this.track.poseAt(lookS);
    const lookLat = trainNear ? 0 : lat * 0.35;
    camera.lookAt(
      look.x - look.tz * lookLat,
      look.y + 1.8,
      look.z + look.tx * lookLat
    );
  }

  private updatePassengerView(camera: THREE.PerspectiveCamera, trainPositionM: number): void {
    // Position in the middle car of the train
    const middleCarM = trainPositionM + this.trainLengthM / 2;
    const carPose = this.track.poseAt(middleCarM);

    // Offset to be inside the car (slightly offset from center)
    const offsetX = carPose.tx * -1 + carPose.tz * 0.5;
    const offsetZ = carPose.tz * -1 - carPose.tx * 0.5;

    camera.position.set(
      carPose.x + offsetX,
      carPose.y + 1.2, // Seating height
      carPose.z + offsetZ
    );

    // Look forward along the track
    camera.lookAt(
      carPose.x + carPose.tx * 10,
      carPose.y + 1.2,
      carPose.z + carPose.tz * 10
    );
  }

  private updateFreeOrbitView(camera: THREE.PerspectiveCamera, trainPositionM: number): void {
    const pose = this.track.poseAt(trainPositionM);

    if (this.freeOrbitTarget) {
      // Orbit around a specific target
      const target = this.freeOrbitTarget;
      camera.position.set(
        target.x + this.freeOrbitDistance * Math.sin(this.freeOrbitPolarAngle) * Math.cos(this.freeOrbitAzimuthalAngle),
        target.y + this.freeOrbitDistance * Math.cos(this.freeOrbitPolarAngle),
        target.z + this.freeOrbitDistance * Math.sin(this.freeOrbitPolarAngle) * Math.sin(this.freeOrbitAzimuthalAngle)
      );
      camera.lookAt(target.x, target.y, target.z);
    } else {
      // Orbit around the train
      camera.position.set(
        pose.x + this.freeOrbitDistance * Math.sin(this.freeOrbitPolarAngle) * Math.cos(this.freeOrbitAzimuthalAngle),
        pose.y + this.freeOrbitDistance * Math.cos(this.freeOrbitPolarAngle),
        pose.z + this.freeOrbitDistance * Math.sin(this.freeOrbitPolarAngle) * Math.sin(this.freeOrbitAzimuthalAngle)
      );
      camera.lookAt(pose.x, pose.y, pose.z);
    }
  }

  private platformFor(currentM: number): StationLayout | null {
    if (this.platforms.length === 0) return null;
    const here = this.platforms.find((l) => currentM >= l.s0 - 40 && currentM <= l.s1 + 40);
    if (here) return here;
    const behind = this.platforms
      .filter((l) => currentM > l.s1 && currentM - l.s1 <= 250)
      .sort((a, b) => b.s1 - a.s1)[0];
    if (behind) return behind;
    const ahead = this.platforms
      .filter((l) => l.s0 >= currentM)
      .sort((a, b) => a.s0 - b.s0)[0];
    return ahead ?? this.platforms[this.platforms.length - 1];
  }
}
