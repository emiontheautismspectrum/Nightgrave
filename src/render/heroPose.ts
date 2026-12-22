/**
 * WHEN a hero shows which pose (pure: no Phaser, no render clock; unit-tested by tests/hero_pose.test.ts). Fed once per
 * sim tick, so the same run of ticks gives the same poses on every display: a render frame without a tick changes
 * nothing. (What a pose looks like: src/render/heroViews.ts.)
 */
import type { HeroAnim } from './heroViews';

/** The hero moved this much (px) in one tick: he runs. */
export const MOVED_PX = 0.3;
/** He runs until this many ticks after his last step: one still tick between two steps does not flip the pose. */
export const MOVE_HOLD_TICKS = 2;

/** A duration in whole ticks, rounded up (150 ms = 9 ticks, not 10 because of a float). */
export const ticksOf = (ms: number, tickMs: number): number => Math.max(0, Math.ceil(ms / tickMs - 1e-6));

export class HeroPose {
  /** The hero's movement in the last tick (a dash included). */
  step = { x: 0, y: 0 };
  private at = -1;
  private movedAt = -Infinity;
  /** The parry pose: its length, the ticks of it shown so far, and the tick on which its hit pause ends. */
  private length = 0;
  private age = 0;
  private pauseEnd = -1;

  constructor(private x: number, private y: number) {}

  /** The sim made a tick (a second call for the same tick does nothing). */
  tick(tick: number, x: number, y: number): void {
    if (tick === this.at) return;
    this.at = tick;
    this.step = { x: x - this.x, y: y - this.y };
    [this.x, this.y] = [x, y];
    if (this.moved()) this.movedAt = tick;
    if (tick > this.pauseEnd) this.age++;
  }

  /** Did he move in the last tick? */
  moved(): boolean {
    return Math.abs(this.step.x) + Math.abs(this.step.y) > MOVED_PX;
  }
  /** Does he run (with the short hold)? */
  moving(): boolean {
    return this.at - this.movedAt < MOVE_HOLD_TICKS;
  }

  /** The game is paused: he stands, and his last step does not count when it goes on. */
  stand(): void {
    this.movedAt = -Infinity;
  }

  /** A parry pose of `length` ticks starts on this tick. */
  parry(length: number): void {
    this.length = length;
    this.age = 0;
    this.pauseEnd = -1;
  }
  /** The parry hit: its pose stands still for `ticks` (a hit during a pause does not make it longer). */
  hit(ticks: number): void {
    if (this.at >= this.pauseEnd) this.pauseEnd = this.at + ticks;
  }
  /** The parry pose has frames left to show; only a dash or a death may end it before. */
  parrying(): boolean {
    return this.age < this.length;
  }
  /** The frame of the parry pose, from 0; the last one waits when the pose outlasts its frames. */
  parryFrame(frames: number): number {
    return Math.min(frames - 1, Math.floor((this.age * frames) / this.length + 1e-6));
  }
}

/** The pose to show after a tick; null = the one that is shown stays (a parry). */
export function wantPose(s: { dashing: boolean; parrying: boolean; moving: boolean; hasRun: boolean }): HeroAnim | null {
  if (s.dashing) return 'dash';
  if (s.parrying) return null;
  return s.hasRun && s.moving ? 'run' : 'idle';
}
