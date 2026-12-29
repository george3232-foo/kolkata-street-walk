import { Walker, floor, radius } from '../src/walk.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const data = JSON.parse(readFileSync('public/data/street.json', 'utf8'));
const w = new Walker(data.obstacles);
const report: any = {};
function check() {
  assert([w.x, w.y, w.eye, w.pitch, w.yaw, w.phase, w.weight].every(Number.isFinite));
}
function test(
  x: number,
  y: number,
  yaw: number,
  t: number,
  speed = false,
  pitch = 0,
  right = 0,
  fps = 60,
) {
  w.set(x, y, yaw, pitch);
  w.advance(0, 0, 0, false);
  check();
  for (let i = 0; i < t * fps; i++) {
    w.advance(1 / fps, right, 1, speed);
    check();
  }
  return { x: w.x, y: w.y, eye: w.eye, distance: w.travel, footsteps: w.step };
}
report.walk = test(0, 0, 0, 5);
report.brisk = test(0, 0, 0, 5, true);
assert(Math.abs(w.vy - 2.15) < 0.0001);
report.frameRate = [20, 30, 60, 90, 144].map((f) => test(0, 0, 0, 5, false, 1.45, 0, f));
assert(
  Math.max(...report.frameRate.map((v: any) => v.distance)) -
    Math.min(...report.frameRate.map((v: any) => v.distance)) <
    0.002,
);
report.down = test(0, 0, 0, 5, false, -1.45);
assert(Math.abs(w.travel - report.walk.distance) < 0.00001);
report.stall = test(-1.69, 7, 0, 5);
assert(w.y < 9.17 - radius + 0.003);
const last = w.step;
for (let i = 0; i < 4 * 60; i++) w.advance(1 / 60, 0, 1, false);
assert(w.step === last);
report.stallExtraSteps = w.step - last;
report.car = test(1, 13.1, Math.PI * 0.5, 4);
assert(w.x < 2.49);
const pole = data.obstacles.find((o: any) => o[0] === 'post');
report.pole = test(1, pole[2], Math.PI * 0.5, 4);
assert(w.x < 2.7);
w.set(1, 10.4, Math.PI * 0.5);
let gap = 10;
for (let i = 0; i < 240; i++) {
  w.advance(1 / 60, 0, 1, false);
  gap = Math.min(gap, Math.hypot(w.x - pole[1], w.y - pole[2]) - pole[3] - radius);
}
assert(gap > -0.001);
report.poleSlideGap = gap;
report.slide = test(1, 13.1, Math.PI * 0.5, 1.6, false, 0, -0.55);
assert(w.y > 13.8 && w.x < 2.49);
report.path = test(0, -32, 0, 60, true);
assert(w.y >= 80.64);
report.return = test(0, 80, Math.PI, 60, true);
assert(w.y < -32.8);
report.kerb = test(-1.7, 3.2, -Math.PI * 0.5, 1.35);
assert(w.eye > 1.707);
assert(floor(4, 20) === 0.126);
report.wall = test(0, 25, Math.PI / 2, 7);
assert(w.x <= 5.05);
console.log(report);
writeFileSync('qa/walking.json', JSON.stringify(report, null, 2));
