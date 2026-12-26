import test from 'node:test';
import assert from 'node:assert/strict';
import { Aim, lead } from '../src/aim.js';

test('a still hand is hit exactly, a moving one is led', () => {
  assert.deepEqual(lead({ x: 0.5, y: 0.5, vx: 0, vy: 0 }, 100), { x: 0.5, y: 0.5 });
  assert.equal(lead({ x: 0.5, y: 0.5, vx: 0.001, vy: 0 }, 100).x, 0.6);
});

test('the first splat lands exactly on target', () => {
  assert.deepEqual(new Aim().place(300, 200, 80, 1000, 700), { x: 300, y: 200 });
});

test('splats thrown apart are not moved', () => {
  const aim = new Aim();
  aim.place(300, 200, 80, 1000, 700);
  assert.deepEqual(aim.place(420, 200, 80, 1000, 700), { x: 420, y: 200 });
});

test('throwing at one spot spreads the splats, close by and on screen', () => {
  const aim = new Aim();
  const spots = Array.from({ length: 6 }, () => aim.place(20, 20, 80, 1000, 700));
  spots.forEach((a, i) => {
    assert.ok(a.x >= 0 && a.y >= 0);
    assert.ok(Math.hypot(a.x - 20, a.y - 20) <= 320);
    for (const b of spots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 95);
  });
});
