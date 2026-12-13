import * as THREE from 'three';
import { Track, Station } from './Track';

export type CameraMode = 'cab' | 'chase' | 'platform' | 'passenger' | 'free';

export interface CameraRigOptions {
  track: Track;
  trainLengthM?: number;
  carSpacingM?: number;
}

export class CameraRig {
  private readonly track: Track;
  private readonly trainLengthM: number;
  private readonly carSpacingM: number;
  private currentMode: CameraMode = 'chase';
  private freeOrbitTarget: THREE.Vector3 | null = null;
  private freeOrbitDistance: number = 10;
  private freeOrbitPolarAngle: number = Math.PI / 4;
  private freeOrbitAzimuthalAngle: number = Math.PI;

  constructor(options: CameraRigOptions) {
    this.track = options.track;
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
    // Find the next station platform
    const nextStation = this.findNextStation(trainPositionM);
    if (!nextStation) {
      // Fallback to chase view if no station found
      this.updateChaseView(camera, trainPositionM);
      return;
    }

    // Position at the end of the platform
    const platformEndM = nextStation.platformEndM ?? nextStation.chainageM;
    const platformPose = this.track.poseAt(platformEndM);

    // Offset to get a good view of the platform
    const offsetX = platformPose.tx * -10 + platformPose.tz * 5;
    const offsetZ = platformPose.tz * -10 - platformPose.tx * 5;

    camera.position.set(
      platformPose.x + offsetX,
      platformPose.y + 2, // Slightly above ground
      platformPose.z + offsetZ
    );

    // Look at the platform
    camera.lookAt(
      platformPose.x,
      platformPose.y,
      platformPose.z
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

  private findNextStation(currentM: number): Station | null {
    // This would normally use the track's stations array
    // For now, return null to use fallback behavior
    return null;
  }
}
