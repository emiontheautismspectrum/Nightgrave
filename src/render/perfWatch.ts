/**
 * The automatic drop to low effects (pure): a running mean of the frame time. One way: once it has dropped it stays down for
 * the session, so a device on the edge never flickers between the two looks (it is fast again BECAUSE it dropped).
 * A mean and not a row of slow frames: a phone that is slow most of the time drops even if single frames are quick, and at
 * 60 Hz a long hitch now and then does not count. Phaser holds the frame time down for the first 120 frames of the page (its start-up
 * cool-down), so nothing drops while the game is still loading. Render only: neither the sim nor the replay knows of it.
 */
export const PERF = {
  /** A mean above this is slow [ms]: a screen of 50 Hz (20 ms) is not, but one hitch of 0.1 s more is; 48 Hz is (docs/LIGHT_V2.md). */
  slowMs: 20.5,
  /** The mean forgets over about this many frames: 30 fps drop in 1 s, 40 fps in 2 s, 45 fps in 3.5 s. */
  frames: 120,
} as const;

export class PerfWatch {
  /** The effects are low from here on, whatever the setting says. */
  dropped = false;
  private mean = 1000 / 60;

  /** One frame of a running game; true on the frame that drops. */
  frame(ms: number): boolean {
    if (this.dropped) return false;
    this.mean += (ms - this.mean) / PERF.frames;
    this.dropped = this.mean > PERF.slowMs;
    return this.dropped;
  }
}
