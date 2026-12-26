import test from 'node:test';
import assert from 'node:assert/strict';
import { ThrowDetector, readHand } from '../src/gesture.js';

const FRAME = 33;

/** Run a list of per-frame readings and collect the throws. */
function play(detector, frames, start = 0) {
  const throws = [];
  let last;
  frames.forEach((readings, i) => {
    last = detector.update(readings, start + i * FRAME);
    throws.push(...last.throws);
  });
  return { throws, hands: last.hands, end: start + frames.length * FRAME };
}

const hand = (size, extra = {}) => ({ x: 0.5, y: 0.5, size, open: true, ...extra });
const hold = (n, size, extra) => Array.from({ length: n }, () => [hand(size, extra)]);
const push = (n, from, to, extra) =>
  Array.from({ length: n }, (_, i) => [hand(from + ((to - from) * (i + 1)) / n, extra)]);

test('holding a palm up loads paint but does not throw', () => {
  const { throws, hands } = play(new ThrowDetector(), hold(60, 0.2));
  assert.equal(throws.length, 0);
  assert.equal(hands[0].ready, true);
  assert.equal(hands[0].load, 1);
});

test('pushing a loaded palm throws exactly once', () => {
  const { throws } = play(new ThrowDetector(), [...hold(20, 0.2), ...push(6, 0.2, 0.3), ...hold(30, 0.3)]);
  assert.equal(throws.length, 1);
});

test('pulling back and pushing again throws again', () => {
  const round = [...hold(20, 0.2), ...push(6, 0.2, 0.3), ...push(8, 0.3, 0.2)];
  const { throws } = play(new ThrowDetector(), [...round, ...round]);
  assert.equal(throws.length, 2);
});

test('a slow drift toward the camera does not throw', () => {
  const { throws } = play(new ThrowDetector(), [...hold(20, 0.2), ...push(120, 0.2, 0.3)]);
  assert.equal(throws.length, 0);
});

test('a fist never throws', () => {
  const closed = { open: false };
  const { throws } = play(new ThrowDetector(), [...hold(20, 0.2, closed), ...push(6, 0.2, 0.35, closed)]);
  assert.equal(throws.length, 0);
});

test('small size jitter does not throw', () => {
  const frames = Array.from({ length: 90 }, (_, i) => [hand(i % 2 ? 0.205 : 0.195)]);
  assert.equal(play(new ThrowDetector(), frames).throws.length, 0);
});

test('a few lost frames during a push still throw', () => {
  const frames = [...hold(20, 0.2), ...push(6, 0.2, 0.32)];
  frames[21] = [];
  frames[22] = [];
  assert.equal(play(new ThrowDetector(), frames).throws.length, 1);
});

test('a longer hold makes a bigger splat', () => {
  const quick = play(new ThrowDetector(), [...hold(10, 0.2), ...push(6, 0.2, 0.3)]).throws[0];
  const full = play(new ThrowDetector(), [...hold(50, 0.2), ...push(6, 0.2, 0.3)]).throws[0];
  assert.ok(full.power > quick.power);
});

test('two hands are tracked apart, whatever order they arrive in', () => {
  const left = (size) => hand(size, { x: 0.25 });
  const right = (size) => hand(size, { x: 0.75 });
  const frames = Array.from({ length: 20 }, (_, i) => (i % 2 ? [left(0.2), right(0.2)] : [right(0.2), left(0.2)]));
  for (let i = 1; i <= 6; i++) frames.push([left(0.2), right(0.2 + i * 0.018)]);
  const { throws, hands } = play(new ThrowDetector(), frames);
  assert.equal(hands.length, 2);
  assert.equal(throws.length, 1);
  assert.equal(throws[0].x, 0.75);
});

/** A flat hand, fingers up. */
function flatHand() {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8 }));
  [0.56, 0.52, 0.48, 0.44].forEach((x, finger) => {
    [0.6, 0.5, 0.45, 0.4].forEach((y, joint) => {
      points[5 + finger * 4 + joint] = { x, y };
    });
  });
  return points;
}
function curl(points, tips) {
  for (const tip of tips) points[tip] = { x: points[tip].x, y: 0.62 };
  return points;
}

test('readHand accepts either hand, whichever way round', () => {
  const mirrored = flatHand().map(({ x, y }) => ({ x: 1 - x, y }));
  assert.equal(readHand(flatHand(), 1).open, true);
  assert.equal(readHand(mirrored, 1).open, true);
});

test('readHand allows one bent finger', () => {
  assert.equal(readHand(curl(flatHand(), [20]), 1).open, true);
});

test('readHand rejects two fingers up and a fist', () => {
  assert.equal(readHand(curl(flatHand(), [16, 20]), 1).open, false);
  assert.equal(readHand(curl(flatHand(), [8, 12, 16, 20]), 1).open, false);
});
