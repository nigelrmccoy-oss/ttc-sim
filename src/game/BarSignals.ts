// TTC Bar Signal System implementation
// Based on ion-LRT signals but adapted for TTC Line 1 operations

import * as THREE from 'three';
import { SignalAspect } from './Signals';

export type BarAspect = 'vertical' | 'horizontal' | 'amber';

export interface BarSignalGroup extends THREE.Group {
    signal: THREE.Group;
    post: THREE.Mesh;
}

const BAR_SIGNAL_SIZE = 0.8; // Size of the bar signal in metres
const BAR_POST_HEIGHT = 3.5; // Height of the signal post in metres
const BAR_POST_RADIUS = 0.1; // Radius of the signal post in metres

/**
 * Convert SignalAspect to BarAspect for visualization
 * @param aspect The signal aspect from Signals.ts
 * @returns The corresponding bar aspect
 */
export function barAspectFor(aspect: SignalAspect): BarAspect {
    switch (aspect) {
        case 'green':
            return 'vertical';
        case 'amber':
            return 'amber';
        case 'red':
            return 'horizontal';
        default:
            return 'horizontal'; // Default to horizontal for unknown aspects
    }
}

/**
 * Create a new bar signal mesh with the specified aspect
 * @param aspect The initial aspect of the bar signal
 * @returns A THREE.Group containing the complete bar signal assembly
 */
export function createBarSignal(aspect: BarAspect = 'horizontal'): BarSignalGroup {
    const group = new THREE.Group() as BarSignalGroup;

    // Create the signal post (vertical pole)
    const postGeometry = new THREE.CylinderGeometry(
        BAR_POST_RADIUS,
        BAR_POST_RADIUS,
        BAR_POST_HEIGHT,
        16
    );
    const postMaterial = new THREE.MeshStandardMaterial({
        color: 0x333333, // Dark grey for the post
        metalness: 0.5,
        roughness: 0.7
    });
    const post = new THREE.Mesh(postGeometry, postMaterial);
    post.position.y = BAR_POST_HEIGHT / 2;
    group.add(post);
    group.post = post;

    // Create the signal head container
    const signalHead = new THREE.Group();
    signalHead.position.y = BAR_POST_HEIGHT + 0.5; // Position above the post

    // Create the bar itself (horizontal by default)
    const barGeometry = new THREE.BoxGeometry(
        BAR_SIGNAL_SIZE,
        0.1,
        0.2
    );
    const horizontalMaterial = new THREE.MeshStandardMaterial({
        color: 0xff0000, // Red for stop (horizontal)
        metalness: 0.3,
        roughness: 0.5
    });
    const verticalMaterial = new THREE.MeshStandardMaterial({
        color: 0x00ff00, // Green for proceed (vertical)
        metalness: 0.3,
        roughness: 0.5
    });
    const amberMaterial = new THREE.MeshStandardMaterial({
        color: 0xffff00, // Yellow for amber
        metalness: 0.3,
        roughness: 0.5
    });

    const bar = new THREE.Mesh(barGeometry, horizontalMaterial);
    signalHead.add(bar);

    group.add(signalHead);
    group.signal = signalHead;

    // Initialize with the specified aspect
    updateBarSignal(group, aspect);

    return group;
}

/**
 * Update an existing bar signal to a new aspect
 * @param signal The bar signal group to update
 * @param aspect The new aspect to display
 */
export function updateBarSignal(signal: BarSignalGroup, aspect: BarAspect): void {
    if (!signal.signal || !signal.signal.children[0]) return;

    const bar = signal.signal.children[0] as THREE.Mesh;
    const barGeometry = new THREE.BoxGeometry(
        BAR_SIGNAL_SIZE,
        0.1,
        0.2
    );

    // Update material based on aspect
    switch (aspect) {
        case 'vertical':
            bar.material = new THREE.MeshStandardMaterial({
                color: 0x00ff00, // Green for proceed
                metalness: 0.3,
                roughness: 0.5
            });
            bar.rotation.x = Math.PI / 2; // Rotate to vertical position
            break;
        case 'horizontal':
            bar.material = new THREE.MeshStandardMaterial({
                color: 0xff0000, // Red for stop
                metalness: 0.3,
                roughness: 0.5
            });
            bar.rotation.x = 0; // Reset to horizontal position
            break;
        case 'amber':
            bar.material = new THREE.MeshStandardMaterial({
                color: 0xffff00, // Yellow for amber
                metalness: 0.3,
                roughness: 0.5
            });
            bar.rotation.x = 0; // Horizontal for amber
            break;
    }

    // Update geometry to ensure proper rendering
    bar.geometry = barGeometry;
}
