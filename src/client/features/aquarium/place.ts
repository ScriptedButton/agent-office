import { FLOOR } from '../../../shared/layout';

/**
 * The office aquarium: against the west wall, between the plant by the exit and the kitchen,
 * facing into the room. Always there, like the potted plants — not an extra. It stands just off
 * the wall: the baseboard is 0.02 proud of it, and the hood and stand top are 0.02 deeper than the tank.
 */
export const AQUARIUM = {
  x: FLOOR.minX + 0.32,
  z: 8.5,
  /** Along the wall. */
  width: 1.22,
  /** Out from the wall, into the room. */
  depth: 0.52,
  height: 1.58,
  stand: 0.7,
  /** rotY: local +z faces +x, into the room. */
  facing: Math.PI / 2,
} as const;

/** Swim limits for fish centers, in the tank's local frame (built facing +z). */
export const TANK = {
  innerX: 0.48,
  innerZ: 0.16,
  floor: 0.2,
  ceiling: 0.62,
} as const;

/** Axis-aligned footprint on the floor, after the tank is turned to face the room. */
export function aquariumFootprint() {
  const halfW = AQUARIUM.width / 2;
  const halfD = AQUARIUM.depth / 2;
  return {
    minX: AQUARIUM.x - halfD,
    maxX: AQUARIUM.x + halfD,
    minZ: AQUARIUM.z - halfW,
    maxZ: AQUARIUM.z + halfW,
  };
}

/** Where fish `i` is at time `t`, in the tank's local frame. */
export function fishInTank(t: number, i: number): { x: number; y: number; z: number } {
  const phase = i * 1.7;
  const swim = 0.32 + (i % 5) * 0.035;
  const bob = 0.45 + (i % 3) * 0.08;
  // Keep centers well inside the glass so the body and tail stay in the water.
  const x = Math.sin(t * swim + phase) * TANK.innerX * 0.68;
  const z = Math.cos(t * (swim * 0.78) + phase * 0.6) * TANK.innerZ * 0.42;
  const y = TANK.floor + (TANK.ceiling - TANK.floor) * (0.5 + 0.36 * Math.sin(t * bob + phase));
  return { x, y, z };
}
