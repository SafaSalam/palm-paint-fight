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

const closed = { open: false };

test('showing an open palm throws once, however long it is held', () => {
  const { throws } = play(new ThrowDetector(), hold(90, 0.2));
  assert.equal(throws.length, 1);
});

test('closing and opening the hand throws again each time', () => {
  const round = [...hold(12, 0.2, closed), ...hold(12, 0.2)];
  const { throws } = play(new ThrowDetector(), [...hold(12, 0.2), ...round, ...round, ...round]);
  assert.equal(throws.length, 4);
});

test('it works on a slow computer', () => {
  const detector = new ThrowDetector();
  let count = 0;
  [true, true, true, false, false, true, true, true, false, false, true, true].forEach((open, i) => {
    count += detector.update([hand(0.2, { open })], i * 200).throws.length;
  });
  assert.equal(count, 3);
});

test('pushing an open palm throws exactly once more', () => {
  const { throws } = play(new ThrowDetector(), [...hold(30, 0.2), ...push(6, 0.2, 0.3), ...hold(30, 0.3)]);
  assert.equal(throws.length, 2);
});

test('a slow drift toward the camera does not count as a push', () => {
  const { throws } = play(new ThrowDetector(), [...hold(30, 0.2), ...push(150, 0.2, 0.3)]);
  assert.equal(throws.length, 1);
});

test('a fist never throws', () => {
  const { throws } = play(new ThrowDetector(), [...hold(30, 0.2, closed), ...push(6, 0.2, 0.35, closed)]);
  assert.equal(throws.length, 0);
});

test('jitter in size or a flickering finger does not throw again', () => {
  const frames = Array.from({ length: 120 }, (_, i) => [hand(i % 2 ? 0.205 : 0.195, { open: i % 15 !== 14 })]);
  assert.equal(play(new ThrowDetector(), frames).throws.length, 1);
});

test('losing the hand for a moment does not throw again', () => {
  const frames = hold(60, 0.2);
  for (let i = 30; i < 38; i++) frames[i] = [];
  assert.equal(play(new ThrowDetector(), frames).throws.length, 1);
});

test('waiting longer makes a bigger splat', () => {
  const after = (wait) =>
    play(new ThrowDetector(), [...hold(12, 0.2), ...hold(wait, 0.2, closed), ...hold(12, 0.2)]).throws[1];
  assert.ok(after(60).power > after(16).power);
});

test('two hands throw apart, whatever order they arrive in', () => {
  const left = (open) => hand(0.2, { x: 0.25, open });
  const right = (open) => hand(0.2, { x: 0.75, open });
  const frames = Array.from({ length: 40 }, (_, i) => {
    const pair = [left(false), right(i > 20)];
    return i % 2 ? pair : pair.reverse();
  });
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
