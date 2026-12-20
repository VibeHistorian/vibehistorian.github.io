export class FrameInterval {
  private lastTimestamp?: number;
  private intervalMs = 0;

  sample(timestamp: number): number {
    const interval = timestamp - (this.lastTimestamp ?? timestamp);
    this.lastTimestamp = timestamp;
    // Smooth frame jitter and ignore long gaps after a stall or backgrounding.
    if (interval > 0 && interval <= 100) {
      this.intervalMs = this.intervalMs ? (7 * this.intervalMs + interval) / 8 : interval;
    }
    return this.intervalMs;
  }

  reset(): void {
    this.lastTimestamp = undefined;
    this.intervalMs = 0;
  }
}
