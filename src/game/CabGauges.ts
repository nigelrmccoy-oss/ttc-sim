/**
 * TTC TS2a Cab Gauges - Microsoft Train Simulator style gauge panel
 *
 * Displays:
 * - Speedometer (km/h)
 * - Brake effort percentage
 * - Motor current (ESTIMATE from Physics force)
 * - Line voltage (600 V DC nominal, ESTIMATE)
 * - Door status lamp
 */

export interface CabGaugeState {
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

export class CabGauges {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private state: CabGaugeState = {
    speedMs: 0,
    lever: 0,
    emergency: false,
    powerScale: 1,
    doorsOpen: false
  };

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
    const width = this.canvas.parentElement?.clientWidth || 400;
    const height = this.canvas.parentElement?.clientHeight || 300;
    this.canvas.width = width;
    this.canvas.height = height;
    this.draw();
  }

  /**
   * Update the gauge state with new values
   */
  update(state: Partial<CabGaugeState>): void {
    this.state = { ...this.state, ...state };
    this.draw();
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
