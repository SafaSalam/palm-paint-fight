// Turns raw hand landmarks into throws. Showing an open hand throws, and so does
// closing and opening it, or pushing an open hand at the camera.
// Pure logic: no DOM, no camera, and time is passed in, so it can be tested.

const WRIST = 0;
const INDEX_BASE = 5;
const MIDDLE_BASE = 9;
const PINKY_BASE = 17;
// [middle joint, tip] of the four fingers. The thumb is too unreliable to use.
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]];

export const TUNING = {
  openMs: 80, // how long a hand must be open to count, to ignore flicker
  closedMs: 80, // how long it must be closed before opening throws again
  fullLoadMs: 1200, // how long until the splat reaches its biggest size
  pushWindowMs: 600, // a push has to happen within this time
  pushGrowth: 1.12, // how much bigger the hand must get; lower is easier
  reloadMs: 450, // pause after a throw
  graceMs: 400, // tolerate lost tracking this long (fast hands blur)
  maxJump: 0.3, // furthest a hand can move between frames, in frame widths
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Describe one hand.
 * @param landmarks 21 points, x and y from 0 to 1, from the unmirrored camera
 * @param aspect frame width / height
 */
export function readHand(landmarks, aspect) {
  // Measure everything in frame widths so x and y are comparable.
  const p = landmarks.map(({ x, y }) => ({ x, y: y / aspect }));
  const wrist = p[WRIST];

  const straight = FINGERS.filter(
    ([joint, tip]) => dist(p[tip], wrist) > dist(p[joint], wrist) * 1.05,
  ).length;

  return {
    x: (landmarks[WRIST].x + landmarks[MIDDLE_BASE].x) / 2,
    y: (landmarks[WRIST].y + landmarks[MIDDLE_BASE].y) / 2,
    // Two measures, so tilting the hand does not look like moving it closer.
    size: Math.max(dist(wrist, p[MIDDLE_BASE]), dist(p[INDEX_BASE], p[PINKY_BASE]) * 1.3),
    // One finger may be bent or misread. Either side of the hand counts: telling
    // them apart needs left/right, which is often wrong in poor light.
    open: straight >= 3,
    points: landmarks,
  };
}

export class ThrowDetector {
  #tracks = [];
  #nextId = 1;

  constructor(tuning = {}) {
    this.tuning = { ...TUNING, ...tuning };
  }

  /** Feed the hands seen in one frame. Returns { hands, throws }. */
  update(readings, now, aspect = 16 / 9) {
    const t = this.tuning;
    this.#tracks = this.#tracks.filter((track) => now - track.seenAt <= t.graceMs);

    const throws = [];
    for (const [track, reading] of this.#match(readings, now, aspect)) {
      const thrown = this.#advance(track, reading, now);
      if (thrown) throws.push(thrown);
    }

    const hands = this.#tracks.map((track) => ({
      id: track.id,
      x: track.x,
      y: track.y,
      size: track.size,
      points: track.points,
      load: this.#load(track, now),
    }));
    return { hands, throws };
  }

  /** Pair readings with known hands, closest pairs first. */
  #match(readings, now, aspect) {
    const pairs = [];
    for (const track of this.#tracks) {
      for (const reading of readings) {
        const gap = Math.hypot(track.x - reading.x, (track.y - reading.y) / aspect);
        if (gap <= this.tuning.maxJump) pairs.push({ track, reading, gap });
      }
    }
    pairs.sort((a, b) => a.gap - b.gap);

    const matched = new Map();
    const used = new Set();
    for (const { track, reading } of pairs) {
      if (matched.has(track) || used.has(reading)) continue;
      matched.set(track, reading);
      used.add(reading);
    }
    for (const reading of readings) {
      if (used.has(reading)) continue;
      const track = {
        id: this.#nextId++,
        size: reading.size,
        armed: true, // opening the hand will throw
        openSince: null,
        closedSince: null,
        reloadAt: now,
        history: [],
        seenAt: now,
      };
      this.#tracks.push(track);
      matched.set(track, reading);
    }
    return matched;
  }

  /** Paint gathered since the last throw, 0 to 1. */
  #load(track, now) {
    return Math.min(1, Math.max(0, now - track.reloadAt) / this.tuning.fullLoadMs);
  }

  #advance(track, reading, now) {
    const t = this.tuning;
    track.x = reading.x;
    track.y = reading.y;
    track.points = reading.points;
    track.seenAt = now;
    // Light smoothing: enough to hide jitter, not enough to hide a push.
    track.size += (reading.size - track.size) * 0.6;

    if (reading.open) {
      if (track.closedSince !== null && now - track.closedSince >= t.closedMs) track.armed = true;
      track.closedSince = null;
      track.openSince ??= now;
    } else {
      track.closedSince ??= now;
      if (now - track.closedSince >= t.closedMs) {
        track.openSince = null;
        track.history = [];
      }
      return null;
    }

    // The tail end of one push must not count as the start of the next.
    if (now < track.reloadAt) return null;
    track.history.push({ at: now, size: track.size });
    track.history = track.history.filter((h) => now - h.at <= t.pushWindowMs);
    if (now - track.openSince < t.openMs) return null;

    const smallest = Math.min(...track.history.map((h) => h.size));
    const pushed = track.size / smallest >= t.pushGrowth;
    if (!track.armed && !pushed) return null;

    const thrown = {
      id: track.id,
      x: track.x,
      y: track.y,
      power: 0.45 + 0.55 * this.#load(track, now),
    };
    track.armed = false;
    track.reloadAt = now + t.reloadMs;
    track.history = [];
    return thrown;
  }
}
