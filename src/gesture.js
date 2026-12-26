// Turns raw hand landmarks into "loaded" and "throw" events.
// Pure logic: no DOM, no camera, and time is passed in, so it can be tested.

const WRIST = 0;
const INDEX_BASE = 5;
const MIDDLE_BASE = 9;
const PINKY_BASE = 17;
// [middle joint, tip] of the four fingers. The thumb is too unreliable to use.
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]];

export const TUNING = {
  loadMs: 250, // how long an open palm is held before it can throw
  fullLoadMs: 1200, // how long until the splat reaches its biggest size
  pushWindowMs: 400, // a push has to happen within this time
  pushGrowth: 1.17, // how much bigger the hand must get; lower is easier
  reloadMs: 450, // pause after a throw
  graceMs: 250, // tolerate lost tracking this long (fast hands blur)
  maxJump: 0.3, // furthest a hand can move between frames, in frame widths
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Describe one hand.
 * @param landmarks 21 points, x and y from 0 to 1, from the unmirrored camera
 * @param handedness the person's real hand, 'Left' or 'Right'
 * @param aspect frame width / height
 */
export function readHand(landmarks, handedness, aspect) {
  // Measure everything in frame widths so x and y are comparable.
  const p = landmarks.map(({ x, y }) => ({ x, y: y / aspect }));
  const wrist = p[WRIST];

  const straight = FINGERS.filter(
    ([joint, tip]) => dist(p[tip], wrist) > dist(p[joint], wrist) * 1.12,
  ).length;

  // Going wrist -> index -> pinky turns one way for a palm and the other way
  // for the back of the hand, and the two hands are mirror images.
  const a = p[INDEX_BASE];
  const b = p[PINKY_BASE];
  const turn = (a.x - wrist.x) * (b.y - wrist.y) - (a.y - wrist.y) * (b.x - wrist.x);
  const facing = handedness === 'Right' ? turn < 0 : turn > 0;

  return {
    x: (landmarks[WRIST].x + landmarks[MIDDLE_BASE].x) / 2,
    y: (landmarks[WRIST].y + landmarks[MIDDLE_BASE].y) / 2,
    // Two measures, so tilting the hand does not look like moving it closer.
    size: Math.max(dist(wrist, p[MIDDLE_BASE]), dist(a, b) * 1.3),
    open: straight === FINGERS.length && facing,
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
      open: track.openSince !== null,
      load: this.#load(track, now),
      ready: this.#ready(track, now),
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
        openSince: null,
        openAt: -Infinity,
        reloadAt: -Infinity,
        history: [],
        seenAt: now,
      };
      this.#tracks.push(track);
      matched.set(track, reading);
    }
    return matched;
  }

  #load(track, now) {
    if (track.openSince === null || now < track.reloadAt) return 0;
    const since = Math.max(track.openSince, track.reloadAt);
    return Math.min(1, (now - since) / this.tuning.fullLoadMs);
  }

  #ready(track, now) {
    return (
      track.openSince !== null &&
      now >= track.reloadAt &&
      now - track.openSince >= this.tuning.loadMs
    );
  }

  #advance(track, reading, now) {
    const t = this.tuning;
    track.x = reading.x;
    track.y = reading.y;
    track.seenAt = now;
    // Light smoothing: enough to hide jitter, not enough to hide a push.
    track.size += (reading.size - track.size) * 0.6;

    if (reading.open) {
      track.openSince ??= now;
      track.openAt = now;
    } else if (now - track.openAt > t.graceMs) {
      track.openSince = null;
      track.history = [];
      return null;
    }

    track.history.push({ at: now, size: track.size });
    track.history = track.history.filter((h) => now - h.at <= t.pushWindowMs);

    if (!reading.open || !this.#ready(track, now)) return null;
    const smallest = Math.min(...track.history.map((h) => h.size));
    const growth = track.size / smallest;
    if (growth < t.pushGrowth) return null;

    const thrown = {
      id: track.id,
      x: track.x,
      y: track.y,
      power: 0.45 + 0.55 * this.#load(track, now),
    };
    track.reloadAt = now + t.reloadMs;
    track.history = [];
    return thrown;
  }
}
