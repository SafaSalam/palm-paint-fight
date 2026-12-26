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

const OPEN = 1.3;
const FIST = 0.7;
const hand = (size, extra = {}) => ({ x: 0.5, y: 0.5, size, openness: OPEN, points: [], ...extra });
const hold = (n, size, extra) => Array.from({ length: n }, () => [hand(size, extra)]);
const push = (n, from, to, extra) =>
  Array.from({ length: n }, (_, i) => [hand(from + ((to - from) * (i + 1)) / n, extra)]);

const closed = { openness: FIST };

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
  [1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1].forEach((open, i) => {
    count += detector.update([hand(0.2, { openness: open ? OPEN : FIST })], i * 200).throws.length;
  });
  assert.equal(count, 3);
});

test('it still throws at two frames a second', () => {
  const detector = new ThrowDetector();
  const count = [0, 500, 1000].reduce((sum, at) => sum + detector.update([hand(0.2)], at).throws.length, 0);
  assert.equal(count, 1);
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

test('jitter or one misread frame does not throw again', () => {
  const frames = Array.from({ length: 120 }, (_, i) => [
    hand(i % 2 ? 0.205 : 0.195, { openness: i % 15 === 14 ? 1.05 : i % 2 ? 1.24 : 1.36 }),
  ]);
  assert.equal(play(new ThrowDetector(), frames).throws.length, 1);
});

test('a loose, half-closed hand is enough for the next throw', () => {
  const { throws } = play(new ThrowDetector(), [...hold(20, 0.2), ...hold(6, 0.2, { openness: 0.98 }), ...hold(10, 0.2)]);
  assert.equal(throws.length, 2);
});

test('a very quick close and open still throws', () => {
  const { throws } = play(new ThrowDetector(), [...hold(20, 0.2), ...hold(3, 0.2, closed), ...hold(10, 0.2)]);
  assert.equal(throws.length, 2);
});

test('a fist the camera loses still gets the next throw ready', () => {
  const frames = [...hold(20, 0.2), ...hold(1, 0.2, { openness: 1.1 }), ...hold(6, 0.2), ...hold(10, 0.2)];
  for (let i = 21; i < 27; i++) frames[i] = [];
  assert.equal(play(new ThrowDetector(), frames).throws.length, 2);
});

test('throws carry the speed of the hand', () => {
  const frames = Array.from({ length: 10 }, (_, i) => [hand(0.2, { x: 0.3 + i * 0.02, openness: i < 5 ? FIST : OPEN })]);
  const [thrown] = play(new ThrowDetector(), frames).throws;
  assert.ok(thrown.vx > 0.0004 && thrown.vx < 0.0008);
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
  const left = (open) => hand(0.2, { x: 0.25, openness: open ? OPEN : FIST });
  const right = (open) => hand(0.2, { x: 0.75, openness: open ? OPEN : FIST });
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

test('readHand scores a flat hand as open, and a fist as closed', () => {
  const flat = flatHand();
  const fist = curl(flatHand(), [8, 12, 16, 20]);
  assert.ok(readHand(flat, flat, 1).openness > 1.25);
  assert.ok(readHand(fist, fist, 1).openness < 1);
});

test('readHand puts the hand in the middle of the palm', () => {
  const { x, y } = readHand(flatHand(), flatHand(), 1);
  assert.ok(Math.abs(x - 0.5) < 0.01);
  assert.ok(y > 0.6 && y < 0.8);
});
