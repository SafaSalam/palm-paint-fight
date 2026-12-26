// Turns raw hand landmarks into throws. Showing an open hand throws, and so does
// closing and opening it, or pushing an open hand at the camera.
// Pure logic: no DOM, no camera, and time is passed in, so it can be tested.

const WRIST = 0;
const KNUCKLES = [5, 9, 13, 17];
// [middle joint, tip] of the four fingers. The thumb is too unreliable to use.
const FINGERS = [[6, 8], [10, 12], [14, 16], [18, 20]];

// Openness is about 1.3 for a flat hand and 0.7 for a fist.
export const TUNING = {
  open: 1.1, // a hand must be at least this open to throw
  closeBy: 0.2, // closing by this much gets the next throw ready
  openBy: 0.12, // opening again by this much throws
  settleMs: 60, // how long a new hand must be seen before it throws
  reloadMs: 250, // shortest time between throws
  pushAfterMs: 700, // a push only counts this long after a throw
  pushWindowMs: 600, // a push has to happen within this time
  pushGrowth: 1.12, // how much bigger the hand must get; lower is easier
  fullLoadMs: 1200, // how long until the splat reaches its biggest size
  graceMs: 400, // tolerate lost tracking this long (fast hands blur)
  maxJump: 0.3, // furthest a hand can move between frames, in frame widths
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
/** How much of a new value to take, so smoothing is equal at any frame rate. */
const follow = (elapsed, smoothingMs) => 1 - Math.exp(-elapsed / smoothingMs);

/**
 * Describe one hand.
 * @param landmarks 21 points in the frame, x and y from 0 to 1
 * @param world the same points in 3D, in metres. Using these means a finger
 *   that leans toward the camera does not look bent.
 * @param aspect frame width / height
 */
export function readHand(landmarks, world, aspect) {
  // Measure in frame widths so x and y are comparable.
  const flat = landmarks.map(({ x, y }) => ({ x, y: y / aspect }));
  const palm = (axis) =>
    landmarks[WRIST][axis] * 0.35 + mean(KNUCKLES.map((i) => landmarks[i][axis])) * 0.65;
  return {
    x: palm('x'),
    y: palm('y'),
    // Two measures, so tilting the hand does not look like moving it closer.
    size: Math.max(dist(flat[WRIST], flat[9]), dist(flat[5], flat[17]) * 1.3),
    openness: mean(
      FINGERS.map(([joint, tip]) => dist(world[tip], world[WRIST]) / dist(world[joint], world[WRIST])),
    ),
    points: landmarks.map(({ x, y }) => ({ x, y })),
  };
}

export class ThrowDetector {
  #tracks = [];
  #nextId = 1;
  #updatedAt = -Infinity;

  constructor(tuning = {}) {
    this.tuning = { ...TUNING, ...tuning };
  }

  /** Feed the hands seen in one frame. Returns { hands, throws }. */
  update(readings, now, aspect = 16 / 9) {
    const t = this.tuning;
    // On a slow computer one frame can take longer than the usual grace.
    const grace = Math.max(t.graceMs, (now - this.#updatedAt) * 1.5);
    this.#updatedAt = now;
    this.#tracks = this.#tracks.filter((track) => now - track.seenAt <= grace);

    const throws = [];
    for (const [track, reading] of this.#match(readings, now, aspect)) {
      const thrown = this.#advance(track, reading, now);
      if (thrown) throws.push(thrown);
    }

    const hands = this.#tracks.map(({ id, x, y, vx, vy, size, points, seenAt, thrownAt }) => ({
      id, x, y, vx, vy, size, points, seenAt, thrownAt,
    }));
    return { hands, throws };
  }

  /** Paint gathered since the last throw, 0 to 1. */
  load({ thrownAt }, now) {
    return Math.min(1, Math.max(0, now - thrownAt - this.tuning.reloadMs) / this.tuning.fullLoadMs);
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
        ...reading,
        id: this.#nextId++,
        vx: 0,
        vy: 0,
        bornAt: now,
        seenAt: now,
        thrownAt: now - this.tuning.pushAfterMs,
        armed: true, // opening the hand will throw
        lowest: -Infinity, // least open since armed; a new hand needs no change
        highest: 0, // most open since the last throw
        history: [],
      };
      this.#tracks.push(track);
      matched.set(track, reading);
    }
    return matched;
  }

  #advance(track, reading, now) {
    const t = this.tuning;
    const elapsed = now - track.seenAt;
    if (elapsed > 0) {
      const quick = follow(elapsed, 35);
      track.vx += ((reading.x - track.x) / elapsed - track.vx) * quick;
      track.vy += ((reading.y - track.y) / elapsed - track.vy) * quick;
      track.size += (reading.size - track.size) * quick;

      // Fists are harder to see than open hands. If a closing hand vanished for
      // a moment, assume it finished closing.
      const wasClosing = track.openness < track.highest - t.closeBy * 0.4;
      if (!track.armed && elapsed >= 100 && wasClosing) this.#arm(track);
      track.openness += (reading.openness - track.openness) * quick;
    }
    track.x = reading.x;
    track.y = reading.y;
    track.points = reading.points;
    track.seenAt = now;

    if (track.armed) {
      track.lowest = Math.min(track.lowest, track.openness);
    } else {
      // Forget the peak slowly, so tilting the hand is not taken for closing.
      track.highest = Math.max(track.openness, track.highest - elapsed * 0.0001);
      if (track.openness < track.highest - t.closeBy) this.#arm(track);
    }

    const isOpen = track.openness >= t.open;
    if (!isOpen) {
      track.history = [];
      return null;
    }
    if (now - track.thrownAt < t.reloadMs || now - track.bornAt < t.settleMs) return null;

    const opened = track.armed && track.openness >= track.lowest + t.openBy;
    if (!opened && !this.#pushed(track, now)) return null;

    const thrown = {
      id: track.id,
      x: track.x,
      y: track.y,
      vx: track.vx,
      vy: track.vy,
      power: this.load(track, now),
    };
    track.armed = false;
    track.highest = track.openness;
    track.thrownAt = now;
    track.history = [];
    return thrown;
  }

  #arm(track) {
    track.armed = true;
    track.lowest = track.openness;
  }

  #pushed(track, now) {
    const t = this.tuning;
    // The tail end of one push must not count as the start of the next.
    if (now - track.thrownAt < t.pushAfterMs) return false;
    track.history.push({ at: now, size: track.size });
    track.history = track.history.filter((h) => now - h.at <= t.pushWindowMs);
    return track.size / Math.min(...track.history.map((h) => h.size)) >= t.pushGrowth;
  }
}
