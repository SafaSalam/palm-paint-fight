// Decides where a splat lands.

const MAX_LEAD_MS = 160;
const REMEMBER = 8;

/** Where a moving hand will be once `ms` have passed. Speed is per ms. */
export function lead({ x, y, vx, vy }, ms) {
  const time = Math.min(MAX_LEAD_MS, Math.max(0, ms));
  return { x: x + vx * time, y: y + vy * time };
}

/** Keeps splats from piling up when a hand throws twice at the same spot. */
export class Aim {
  #recent = [];

  clear() {
    this.#recent = [];
  }

  /** Returns x, y or, if that was just painted, the closest clear spot. */
  place(x, y, radius, width, height) {
    let spot = { x: Math.min(width, Math.max(0, x)), y: Math.min(height, Math.max(0, y)) };
    if (!this.#isClear(spot, radius)) spot = this.#nearestClear(spot, radius, width, height) ?? spot;
    this.#recent.push({ ...spot, radius });
    if (this.#recent.length > REMEMBER) this.#recent.shift();
    return spot;
  }

  #isClear({ x, y }, radius) {
    return this.#recent.every((r) => Math.hypot(r.x - x, r.y - y) >= (r.radius + radius) * 0.6);
  }

  #nearestClear({ x, y }, radius, width, height) {
    // Start at a random angle so repeated throws do not form a pattern.
    const start = Math.random() * Math.PI * 2;
    for (let distance = radius * 0.5; distance <= radius * 4; distance += radius * 0.25) {
      for (let i = 0; i < 16; i++) {
        const angle = start + (i / 16) * Math.PI * 2;
        const spot = { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance };
        const onScreen = spot.x >= 0 && spot.x <= width && spot.y >= 0 && spot.y <= height;
        if (onScreen && this.#isClear(spot, radius)) return spot;
      }
    }
    return null;
  }
}
