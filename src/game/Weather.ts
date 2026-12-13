/** Time of day lighting values and weather states for open and bridge sections. */
export interface Lighting {
  ambient: [number, number, number];
  directional: [number, number, number];
  fogColor: [number, number, number];
}

/** Weather conditions affecting adhesion and visibility. */
export interface WeatherConditions {
  rainIntensity: number; // 0 to 1
  snowIntensity: number; // 0 to 1
  fogDistance: number; // metres
  adhesionFactor: number; // 0 to 1, where 1 is dry conditions
}

/** Time of day and weather system for the simulation. */
export class Weather {
  private timeOfDay: number; // 0 = midnight, 1 = noon
  private lightingPresets: Record<string, Lighting>;
  private weatherConditions: WeatherConditions;

  constructor() {
    this.timeOfDay = 0.5; // Default to midday
    this.lightingPresets = {
      dawn: {
        ambient: [0.2, 0.15, 0.2],
        directional: [0.8, 0.7, 0.9],
        fogColor: [0.3, 0.2, 0.4]
      },
      day: {
        ambient: [0.4, 0.4, 0.5],
        directional: [1.0, 1.0, 1.0],
        fogColor: [0.6, 0.7, 0.8]
      },
      dusk: {
        ambient: [0.2, 0.15, 0.2],
        directional: [0.6, 0.5, 0.7],
        fogColor: [0.3, 0.2, 0.4]
      },
      night: {
        ambient: [0.05, 0.05, 0.1],
        directional: [0.2, 0.2, 0.3],
        fogColor: [0.1, 0.1, 0.2]
      }
    };
    this.weatherConditions = {
      rainIntensity: 0,
      snowIntensity: 0,
      fogDistance: 500,
      adhesionFactor: 1.0
    };
  }

  /** Set time of day (0 = midnight, 1 = noon). */
  setTimeOfDay(time: number): void {
    this.timeOfDay = Math.max(0, Math.min(1, time));
  }

  /** Get lighting values based on current time of day. */
  getLighting(): Lighting {
    const hour = (this.timeOfDay * 24) % 24;
    let preset: Lighting;

    if (hour >= 5 && hour < 8) { // Dawn
      preset = this.lightingPresets.dawn;
    } else if (hour >= 8 && hour < 17) { // Day
      preset = this.lightingPresets.day;
    } else if (hour >= 17 && hour < 20) { // Dusk
      preset = this.lightingPresets.dusk;
    } else { // Night
      preset = this.lightingPresets.night;
    }

    return preset;
  }

  /** Set weather conditions. */
  setWeather(rain: number, snow: number): void {
    this.weatherConditions.rainIntensity = Math.max(0, Math.min(1, rain));
    this.weatherConditions.snowIntensity = Math.max(0, Math.min(1, snow));

    // Calculate fog distance and adhesion based on weather
    const weatherFactor = 1 - (this.weatherConditions.rainIntensity * 0.3 + this.weatherConditions.snowIntensity * 0.5);
    this.weatherConditions.fogDistance = 200 + 800 * weatherFactor;
    this.weatherConditions.adhesionFactor = 0.7 + 0.3 * weatherFactor;
  }

  /** Get current weather conditions. */
  getWeather(): WeatherConditions {
    return { ...this.weatherConditions };
  }

  /** Get weather effects for a specific section class. Only affects open and bridge sections. */
  getSectionWeatherEffects(sectionClass: 'tunnel' | 'open' | 'bridge'): {
    fogDistance: number;
    adhesionFactor: number;
  } {
    if (sectionClass === 'tunnel') {
      // Tunnels have no weather effects
      return {
        fogDistance: 1000, // Tunnels are well-lit
        adhesionFactor: 1.0 // No weather impact in tunnels
      };
    }

    // Open and bridge sections are affected by weather
    return {
      fogDistance: this.weatherConditions.fogDistance,
      adhesionFactor: this.weatherConditions.adhesionFactor
    };
  }
}
