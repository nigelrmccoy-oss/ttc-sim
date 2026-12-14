// TTC Signal Layer implementation
// Renders signals along the track based on their type and aspect

import * as THREE from 'three';
import { SignalDef, SignalAspect, SignalKind } from './Signals';
import { BarSignalGroup, createBarSignal, updateBarSignal, barAspectFor } from './BarSignals';

export interface SignalLayerOptions {
    signalSystem: any; // Will be SignalSystem from Signals.ts
    scene: THREE.Scene;
    trackSpline?: THREE.LineCurve3;
}

export class SignalLayer {
    private signals: SignalDef[] = [];
    private signalGroups: Map<string, THREE.Group> = new Map();
    private scene: THREE.Scene;
    private signalSystem: any;
    private trackSpline?: THREE.LineCurve3;

    constructor(options: SignalLayerOptions) {
        this.scene = options.scene;
        this.signalSystem = options.signalSystem;
        this.trackSpline = options.trackSpline;
    }

    /**
     * Load signals from JSON data
     * @param signalData Array of SignalDef objects
     */
    load(signalData: SignalDef[]): void {
        if (!signalData) return;

        // Clear existing signals
        for (const group of this.signalGroups.values()) {
            this.scene.remove(group);
        }
        this.signalGroups.clear();

        this.signals = [...signalData];

        // Create signal meshes for each signal definition
        for (const signal of this.signals) {
            if (!signal) continue;

            const group = this.createSignalMesh(signal);
            if (group) {
                this.signalGroups.set(signal.id, group);
                this.scene.add(group);
            }
        }
    }

    /**
     * Update signal aspects based on current state
     * @param trainS Current position of the train in metres
     * @param simTime Current simulation time
     */
    update(trainS: number, simTime: number): void {
        if (!this.signalSystem) return;

        // Get current aspects from signal system
        const aspects = this.signalSystem.update(trainS, 0, simTime);

        // Update each signal's visual state
        for (const [id, aspect] of aspects) {
            const group = this.signalGroups.get(id);
            if (!group) continue;

            const signal = this.signals.find(s => s.id === id);
            if (!signal) continue;

            this.updateSignalAspect(group, signal, aspect as SignalAspect);
        }
    }

    /**
     * Create a mesh for a specific signal based on its kind
     * @param signal The signal definition
     * @returns A THREE.Group containing the signal mesh
     */
    private createSignalMesh(signal: SignalDef): THREE.Group | null {
        if (!signal) return null;

        const group = new THREE.Group();
        group.name = `signal-${signal.id}`;

        // Position the signal along the track
        this.positionSignal(group, signal.s);

        // Create the appropriate signal type
        switch (signal.kind) {
            case 'bar':
                const barSignal = createBarSignal('horizontal');
                group.add(barSignal);
                break;
            case 'block':
                const blockSignal = this.createBlockSignal();
                group.add(blockSignal);
                break;
            case 'switch':
                const switchSignal = this.createSwitchSignal();
                group.add(switchSignal);
                break;
            case 'traffic':
                const trafficSignal = this.createTrafficSignal();
                group.add(trafficSignal);
                break;
            default:
                return null;
        }

        return group;
    }

    /**
     * Position a signal along the track at the specified chainage
     * @param group The signal group to position
     * @param s The chainage (metres from start)
     */
    private positionSignal(group: THREE.Group, s: number): void {
        if (!this.trackSpline) {
            // Fallback positioning without spline
            group.position.set(0, 0, -s);
            return;
        }

        // Calculate position along the track spline
        const totalLength = this.trackSpline.getLength();
        const t = Math.min(Math.max(0, s / totalLength), 1);
        const point = this.trackSpline.getPointAt(t);

        group.position.copy(point);

        // Orient the signal to face along the track
        if (s > 0 && s < totalLength) {
            const nextPoint = this.trackSpline.getPointAt(Math.min(1, t + 0.01));
            const direction = new THREE.Vector3().subVectors(nextPoint, point).normalize();
            group.lookAt(point.clone().add(direction));
        }
    }

    /**
     * Update a signal's visual aspect
     * @param group The signal group
     * @param signal The signal definition
     * @param aspect The current aspect
     */
    private updateSignalAspect(group: THREE.Group, signal: SignalDef, aspect: SignalAspect): void {
        if (!group || !signal) return;

        const children = group.children;
        if (children.length === 0) return;

        const signalMesh = children[0];

        switch (signal.kind) {
            case 'bar':
                // Update bar signal aspect
                const barSignal = signalMesh as BarSignalGroup;
                updateBarSignal(barSignal, barAspectFor(aspect));
                break;
            case 'block':
                this.updateBlockSignal(signalMesh as THREE.Group, aspect);
                break;
            case 'switch':
                this.updateSwitchSignal(signalMesh as THREE.Group, aspect);
                break;
            case 'traffic':
                this.updateTrafficSignal(signalMesh as THREE.Group, aspect);
                break;
        }
    }

    /**
     * Create a block signal (three-lens colour-light head)
     * @returns A THREE.Group containing the block signal
     */
    private createBlockSignal(): THREE.Group {
        const group = new THREE.Group();

        // Create three lenses (red, amber, green) stacked vertically
        const lensSize = 0.3;
        const lensSpacing = 0.15;

        for (let i = 0; i < 3; i++) {
            const lensGeometry = new THREE.CylinderGeometry(
                lensSize / 2,
                lensSize / 2,
                0.05,
                16
            );

            // Red, amber, green from bottom to top
            const colors = [0xff0000, 0xffff00, 0x00ff00];
            const material = new THREE.MeshStandardMaterial({
                color: colors[i],
                metalness: 0.2,
                roughness: 0.3,
                transparent: true,
                opacity: 0.8
            });

            const lens = new THREE.Mesh(lensGeometry, material);
            lens.position.y = (i - 1) * (lensSize + lensSpacing);
            group.add(lens);
        }

        return group;
    }

    /**
     * Update block signal aspect
     * @param group The block signal group
     * @param aspect The current aspect
     */
    private updateBlockSignal(group: THREE.Group, aspect: SignalAspect): void {
        if (!group || group.children.length < 3) return;

        // Turn off all lenses first
        for (let i = 0; i < 3; i++) {
            const lens = group.children[i] as THREE.Mesh;
            lens.material = new THREE.MeshStandardMaterial({
                color: [0xff0000, 0xffff00, 0x00ff00][i],
                metalness: 0.2,
                roughness: 0.3,
                transparent: true,
                opacity: 0.1 // Dim when off
            });
        }

        // Turn on the appropriate lens based on aspect
        switch (aspect) {
            case 'red':
                this.setLensOn(group, 0); // Red
                break;
            case 'amber':
                this.setLensOn(group, 1); // Amber
                break;
            case 'green':
                this.setLensOn(group, 2); // Green
                break;
        }
    }

    /**
     * Set a lens to "on" state
     * @param group The signal group
     * @param index The lens index (0=red, 1=amber, 2=green)
     */
    private setLensOn(group: THREE.Group, index: number): void {
        if (!group || index < 0 || index >= group.children.length) return;

        const lens = group.children[index] as THREE.Mesh;
        lens.material = new THREE.MeshStandardMaterial({
            color: [0xff0000, 0xffff00, 0x00ff00][index],
            metalness: 0.2,
            roughness: 0.3,
            transparent: true,
            opacity: 0.9 // Bright when on
        });
    }

    /**
     * Create a switch signal (small box with one lamp)
     * @returns A THREE.Group containing the switch signal
     */
    private createSwitchSignal(): THREE.Group {
        const group = new THREE.Group();

        // Create a small box for the signal housing
        const housingGeometry = new THREE.BoxGeometry(0.2, 0.15, 0.1);
        const housingMaterial = new THREE.MeshStandardMaterial({
            color: 0x555555,
            metalness: 0.3,
            roughness: 0.5
        });
        const housing = new THREE.Mesh(housingGeometry, housingMaterial);
        group.add(housing);

        // Create a single lens (green by default)
        const lensGeometry = new THREE.SphereGeometry(0.08, 16, 16);
        const lensMaterial = new THREE.MeshStandardMaterial({
            color: 0x00ff00,
            metalness: 0.2,
            roughness: 0.3,
            transparent: true,
            opacity: 0.8
        });
        const lens = new THREE.Mesh(lensGeometry, lensMaterial);
        lens.position.y = 0.05;
        group.add(lens);

        return group;
    }

    /**
     * Update switch signal aspect
     * @param group The switch signal group
     * @param aspect The current aspect
     */
    private updateSwitchSignal(group: THREE.Group, aspect: SignalAspect): void {
        if (!group || group.children.length < 2) return;

        const lens = group.children[1] as THREE.Mesh;

        // Switch signals only show green or red
        switch (aspect) {
            case 'green':
                lens.material = new THREE.MeshStandardMaterial({
                    color: 0x00ff00,
                    metalness: 0.2,
                    roughness: 0.3,
                    transparent: true,
                    opacity: 0.9
                });
                break;
            default:
                // Red or amber - show red
                lens.material = new THREE.MeshStandardMaterial({
                    color: 0xff0000,
                    metalness: 0.2,
                    roughness: 0.3,
                    transparent: true,
                    opacity: 0.9
                });
                break;
        }
    }

    /**
     * Create a traffic signal (standard three-light road signal)
     * @returns A THREE.Group containing the traffic signal
     */
    private createTrafficSignal(): THREE.Group {
        const group = new THREE.Group();

        // Create a post
        const postGeometry = new THREE.CylinderGeometry(0.05, 0.05, 2.5, 8);
        const postMaterial = new THREE.MeshStandardMaterial({
            color: 0x333333,
            metalness: 0.5,
            roughness: 0.7
        });
        const post = new THREE.Mesh(postGeometry, postMaterial);
        post.position.y = 1.25;
        group.add(post);

        // Create three lenses (red on top, amber middle, green bottom)
        const lensSize = 0.2;
        const lensSpacing = 0.3;

        for (let i = 0; i < 3; i++) {
            const lensGeometry = new THREE.SphereGeometry(lensSize, 16, 16);

            // Red, amber, green from top to bottom
            const colors = [0xff0000, 0xffff00, 0x00ff00];
            const material = new THREE.MeshStandardMaterial({
                color: colors[i],
                metalness: 0.2,
                roughness: 0.3,
                transparent: true,
                opacity: 0.1 // Start dimmed
            });

            const lens = new THREE.Mesh(lensGeometry, material);
            lens.position.y = 2.5 - (i * (lensSize * 2 + lensSpacing));
            group.add(lens);
        }

        return group;
    }

    /**
     * Update traffic signal aspect
     * @param group The traffic signal group
     * @param aspect The current aspect
     */
    private updateTrafficSignal(group: THREE.Group, aspect: SignalAspect): void {
        if (!group || group.children.length < 4) return;

        // Turn off all lenses first
        for (let i = 1; i < 4; i++) {
            const lens = group.children[i] as THREE.Mesh;
            lens.material = new THREE.MeshStandardMaterial({
                color: [0xff0000, 0xffff00, 0x00ff00][i-1],
                metalness: 0.2,
                roughness: 0.3,
                transparent: true,
                opacity: 0.1 // Dim when off
            });
        }

        // Turn on the appropriate lens based on aspect
        switch (aspect) {
            case 'red':
                this.setTrafficLensOn(group, 1); // Red (index 1)
                break;
            case 'amber':
                this.setTrafficLensOn(group, 2); // Amber (index 2)
                break;
            case 'green':
                this.setTrafficLensOn(group, 3); // Green (index 3)
                break;
        }
    }

    /**
     * Set a traffic signal lens to "on" state
     * @param group The signal group
     * @param index The lens index (1=red, 2=amber, 3=green)
     */
    private setTrafficLensOn(group: THREE.Group, index: number): void {
        if (!group || index < 1 || index >= group.children.length) return;

        const lens = group.children[index] as THREE.Mesh;
        lens.material = new THREE.MeshStandardMaterial({
            color: [0xff0000, 0xffff00, 0x00ff00][index-1],
            metalness: 0.2,
            roughness: 0.3,
            transparent: true,
            opacity: 0.9 // Bright when on
        });
    }

    /**
     * Get the next signal ahead of the train
     * @param trainS Current position of the train
     * @returns The next signal definition or undefined
     */
    getNextSignal(trainS: number): SignalDef | undefined {
        if (!this.signalSystem) return undefined;
        return this.signalSystem.nextSignal(trainS);
    }

    /**
     * Check if train crossed any red signals since last update
     * @param prevS Previous position of the train
     * @param currentS Current position of the train
     * @returns True if a red signal was crossed
     */
    crossedOnRed(prevS: number | undefined, currentS: number): boolean {
        if (!this.signalSystem) return false;
        return this.signalSystem.crossedOnRed(prevS, currentS);
    }

    /**
     * Get the count of loaded signals
     * @returns Number of signals loaded
     */
    get signalCount(): number {
        return this.signals.length;
    }
}
