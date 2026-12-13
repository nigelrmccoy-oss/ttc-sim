/** Track monitor HUD strip for Microsoft Train Simulator-style display */
export class TrackMonitor {
  private container: HTMLElement;
  private currentSpeedElement: HTMLElement;
  private nextSpeedElement: HTMLElement;
  private signalElement: HTMLElement;
  private stopDistanceElement: HTMLElement;

  constructor() {
    // Create HUD container
    this.container = document.createElement('div');
    this.container.style.position = 'absolute';
    this.container.style.bottom = '20px';
    this.container.style.left = '50%';
    this.container.style.transform = 'translateX(-50%)';
    this.container.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
    this.container.style.padding = '8px 16px';
    this.container.style.borderRadius = '4px';
    this.container.style.fontFamily = 'monospace';
    this.container.style.color = 'white';
    this.container.style.fontSize = '12px';
    this.container.style.zIndex = '1000';
    this.container.style.border = '1px solid rgba(255, 255, 255, 0.3)';

    // Create HUD elements
    this.currentSpeedElement = document.createElement('div');
    this.currentSpeedElement.style.marginBottom = '4px';
    this.nextSpeedElement = document.createElement('div');
    this.nextSpeedElement.style.marginBottom = '4px';
    this.signalElement = document.createElement('div');
    this.signalElement.style.marginBottom = '4px';
    this.stopDistanceElement = document.createElement('div');

    // Build the HUD layout
    this.container.appendChild(this.currentSpeedElement);
    this.container.appendChild(this.nextSpeedElement);
    this.container.appendChild(this.signalElement);
    this.container.appendChild(this.stopDistanceElement);

    // Add to document body
    document.body.appendChild(this.container);
  }

  /** Update the track monitor display with new values */
  update(
    currentSpeed: number | null,
    nextSpeed: number | null,
    distanceToNextSpeed: number | null,
    signalCode: string | null,
    distanceToNextStop: number | null
  ): void {
    // Current speed limit
    if (currentSpeed !== null) {
      this.currentSpeedElement.innerHTML = `<strong>Current:</strong> ${this.formatSpeed(currentSpeed)}`;
    } else {
      this.currentSpeedElement.textContent = 'Current: No limit';
    }

    // Next speed limit
    if (nextSpeed !== null && distanceToNextSpeed !== null) {
      this.nextSpeedElement.innerHTML = `<strong>Next:</strong> ${this.formatSpeed(nextSpeed)} in ${this.formatDistance(distanceToNextSpeed)}`;
    } else if (nextSpeed !== null) {
      this.nextSpeedElement.innerHTML = `<strong>Next:</strong> ${this.formatSpeed(nextSpeed)}`;
    } else {
      this.nextSpeedElement.textContent = 'Next: No next limit';
    }

    // Signal code
    if (signalCode !== null) {
      this.signalElement.innerHTML = `<strong>Signal:</strong> ${signalCode}`;
    } else {
      this.signalElement.textContent = 'Signal: No signal';
    }

    // Distance to next stop
    if (distanceToNextStop !== null) {
      this.stopDistanceElement.innerHTML = `<strong>Stop:</strong> ${this.formatDistance(distanceToNextStop)}`;
    } else {
      this.stopDistanceElement.textContent = 'Stop: No stop';
    }
  }

  private formatSpeed(speed: number): string {
    // Convert m/s to km/h and round
    const kmh = Math.round(speed * 3.6);
    return `${kmh} km/h`;
  }

  private formatDistance(distance: number): string {
    // Format distance in metres with appropriate units
    if (distance >= 1000) {
      return `${Math.round(distance / 100) / 10} km`;
    }
    return `${Math.round(distance)} m`;
  }

  /** Remove the HUD from the document */
  dispose(): void {
    if (this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
  }
}
