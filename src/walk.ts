import type { Block } from './engine';
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const radius = 0.226;
export function floor(x: number, y: number) {
  if (y < -26.15) return y < -33.15 ? 0.146 : 0;
  if (x < -2.56) return y < -2 ? 0.12 : 0.11;
  if (y > 10.15) return x > (y > 37.28 ? 2.402 : 2.87) ? 0.126 : 0;
  if (y > 7.27 && x > 3.05 + (10.15 - y) * 0.525) return Math.max(0.04, 0.123 - (10.15 - y) * 0.04);
  if (x > 3.95) return y < 2.45 ? 0.12 : y > 2.5 ? 0.04 : 0;
  return 0;
}
export class Walker {
  x = -0.46;
  y = 3.84;
  eye = 1.6;
  yaw = 0.107;
  pitch = 0.048;
  vx = 0;
  vy = 0;
  phase = 0;
  travel = 0;
  step = 0;
  weight = 0;
  readonly blocks: Block[];
  constructor(blocks: Block[]) {
    this.blocks = blocks;
  }
  set(x: number, y: number, yaw: number, pitch = 0) {
    this.x = x;
    this.y = y;
    this.yaw = yaw;
    this.pitch = pitch;
    this.vx = this.vy = this.phase = this.travel = this.step = this.weight = 0;
    this.resolve();
    this.eye = 1.6 + floor(this.x, this.y);
  }
  resolve() {
    // The cross street widens into the T intersection. Shelter visitors from the unfinished side returns.
    this.y = clamp(this.y, -32.85, 80.65);
    const width = this.y < -26 ? Math.min(12, (-26 - this.y) * 5) : 0;
    this.x = clamp(this.x, -4.16 - width, 5.04 + width);
    for (let pass = 0; pass < 2; pass++)
      for (const [kind, a, b, c, d] of this.blocks) {
        if (d === undefined) {
          const dx = this.x - a,
            dy = this.y - b,
            r = c + radius;
          const l = dx * dx + dy * dy;
          if (l >= r * r) continue;
          if (!l) {
            this.x += r;
            continue;
          }
          const k = r / Math.sqrt(l) - 1;
          this.x += dx * k;
          this.y += dy * k;
          continue;
        }
        if (this.x < a - radius || this.x > c + radius || this.y < b - radius || this.y > d + radius)
          continue;
        const dx = this.x - clamp(this.x, a, c),
          dy = this.y - clamp(this.y, b, d),
          l = dx * dx + dy * dy;
        if (l >= radius * radius) continue;
        if (l > 0) {
          const k = radius / Math.sqrt(l) - 1;
          this.x += dx * k;
          this.y += dy * k;
        } else {
          const l = Math.min(this.x - a, c - this.x, this.y - b, d - this.y);
          if (l === this.x - a) this.x = a - radius;
          else if (l === c - this.x) this.x = c + radius;
          else if (l === this.y - b) this.y = b - radius;
          else this.y = d + radius;
        }
      }
  }
  // Alternate projection on a pole and the corner of a car can leave a very narrow gap.
  // Test the result against both and retreat to the last safe point if they disagree.
  private clearAt(x: number, y: number) {
    for (const [, a, b, c, d] of this.blocks) {
      if (d === undefined) {
        if ((x - a) ** 2 + (y - b) ** 2 < (radius + c - 1e-6) ** 2) return false;
      } else if (
        x >= a - radius &&
        x <= c + radius &&
        y >= b - radius &&
        y <= d + radius &&
        (x - clamp(x, a, c)) ** 2 + (y - clamp(y, b, d)) ** 2 < (radius - 1e-6) ** 2
      )
        return false;
    }
    return true;
  }
  advance(dt: number, right: number, forward: number, brisk: boolean, onstep?: (kind: number) => void) {
    if (!(dt > 0)) return;
    const t = Math.max(1, Math.ceil(dt * 120)),
      h = dt / t,
      sp = (brisk ? 2.15 : 1.48) / Math.max(1, Math.hypot(right, forward));
    const s = Math.sin(this.yaw),
      c = Math.cos(this.yaw),
      tx = sp * (c * right + s * forward),
      ty = sp * (c * forward - s * right);
    for (let i = 0; i < t; i++) {
      const acceleration = right || forward ? 13 : 19;
      const rate = 1 - Math.exp(-acceleration * h);
      const incX = tx * h + ((this.vx - tx) * rate) / acceleration,
        incY = ty * h + ((this.vy - ty) * rate) / acceleration;
      this.vx += (tx - this.vx) * rate;
      this.vy += (ty - this.vy) * rate;
      if (Math.abs(this.vx) < 0.0001) this.vx = 0;
      if (Math.abs(this.vy) < 0.0001) this.vy = 0;
      const x = this.x,
        y = this.y;
      this.x += incX;
      this.y += incY;
      this.resolve();
      if (!this.clearAt(this.x, this.y)) {
        this.x = x;
        this.y = y;
      }
      const dx = this.x - x,
        dy = this.y - y,
        dist = Math.hypot(dx, dy);
      if (Math.abs(dx) < 1e-8) this.vx = 0;
      if (Math.abs(dy) < 1e-8) this.vy = 0;
      this.travel += dist;
      this.phase += (dist * Math.PI) / (brisk ? 0.81 : 0.723);
      this.weight += (Math.min(1, dist / h / 1.18) - this.weight) * (1 - Math.exp(-14 * h));
      const z = floor(this.x, this.y);
      this.eye += (1.6 + z - this.eye) * (1 - Math.exp(-16 * h));
      if (this.phase >= Math.PI * (this.step + 0.5)) {
        this.step++;
        onstep?.(z > 0.02 ? 1 : 0);
      }
    }
  }
}
