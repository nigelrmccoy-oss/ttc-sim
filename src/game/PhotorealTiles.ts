import { Game } from './Game';
import { OLAT, OLON } from './geo';

export const GOOGLE_P3DT_ION_ASSET = 2275207;
export const GEOID_N_KW_M = -36;

export type PhotorealStatus =
    | 'off'
    | 'missing_token'
    | 'loading'
    | 'ready'
    | 'error';

export class PhotorealTiles {
    private game: Game;
    private status: PhotorealStatus = 'off';
    private token?: string;
    private loadedTileCount: number = 0;

    constructor(game: Game) {
        this.game = game;
        this.token = import.meta.env.VITE_CESIUM_ION_TOKEN;
        if (!this.token) {
            this.status = 'missing_token';
        }
    }

    getStatus(): PhotorealStatus {
        return this.status;
    }

    toggle(): void {
        if (this.status === 'off') {
            if (!this.token) {
                this.status = 'missing_token';
                return;
            }
            this.status = 'loading';
            // Load tiles here in the actual implementation
            this.loadedTileCount = 0; // Reset counter on reload
            this.status = 'ready';
        } else {
            this.status = 'off';
        }
    }

    isEnabled(): boolean {
        return this.status === 'ready';
    }

    getAttribution(): string {
        return 'Imagery ©2023 Google, Cesium ion';
    }

    incrementLoadedTiles(count: number = 1): void {
        this.loadedTileCount += count;
    }

    getDebugInfo(): string {
        return `Photoreal: tiles loaded ${this.loadedTileCount}`;
    }
}
