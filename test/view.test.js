import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEWS, ViewPicker, brighten, brightnessOf, toFrame } from '../src/view.js';

test('the full view leaves points where they are', () => {
  assert.deepEqual(toFrame(VIEWS[0], { x: 0.2, y: 0.9 }), { x: 0.2, y: 0.9 });
});

test('zoomed points map back to the full frame', () => {
  const view = { x: 0.75, y: 0.5, zoom: 2 };
  assert.deepEqual(toFrame(view, { x: 0.5, y: 0.5 }), { x: 0.75, y: 0.5 });
  assert.deepEqual(toFrame(view, { x: 0, y: 1 }), { x: 0.5, y: 0.75 });
});

test('the picker tries every view while nothing is found', () => {
  const picker = new ViewPicker();
  const seen = new Set();
  for (let i = 0; i < VIEWS.length; i++) {
    seen.add(picker.current);
    picker.update([]);
  }
  assert.equal(seen.size, VIEWS.length);
  assert.equal(picker.current, VIEWS[0]);
});

test('the picker keeps a zoomed view for a far hand and drops it for a near one', () => {
  const picker = new ViewPicker();
  while (picker.current.zoom <= 1) picker.update([]);
  const zoomed = picker.current;
  assert.ok(zoomed.zoom > 1);
  picker.update([0.04]);
  assert.equal(picker.current, zoomed);
  picker.update([0.12]);
  assert.equal(picker.current, VIEWS[0]);
});

test('dark pixels are brightened, bright ones are left alone, alpha is kept', () => {
  const dark = new Uint8ClampedArray(64 * 4).fill(10);
  brighten(dark, brightnessOf(dark));
  assert.equal(dark[0], 120);
  assert.equal(dark[3], 10);
  const bright = new Uint8ClampedArray(64 * 4).fill(220);
  brighten(bright, brightnessOf(bright));
  assert.equal(bright[0], 220);
});

test('a lit hand in a dark room is not overexposed', () => {
  const pixels = new Uint8ClampedArray(100 * 64).fill(2);
  pixels.fill(110, 0, 10 * 64);
  brighten(pixels, brightnessOf(pixels));
  assert.equal(pixels[0], 220);
});
