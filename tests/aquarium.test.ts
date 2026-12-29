import test from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_DOOR, FLOOR, PLANTS } from '../src/shared/layout.js';
import { AQUARIUM, aquariumFootprint, fishInTank, TANK } from '../src/client/features/aquarium/place.js';

/** Same as the player's body in player/collide.ts. */
const RADIUS = 0.32;

/** Kitchen colliders from world/kitchen.ts: the counter, then the fridge. */
const KITCHEN = [
  { minX: -17, maxX: -12, minZ: 11.7, maxZ: 12.7 },
  { minX: -11.85, maxX: -10.75, minZ: 11.7, maxZ: 12.7 },
];

function overlaps(
  a: { minX: number; maxX: number; minZ: number; maxZ: number },
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
  pad = 0,
) {
  return a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
}

test('the aquarium stands against the west wall, inside the office', () => {
  const box = aquariumFootprint();
  assert.ok(box.minX >= FLOOR.minX - 0.02, 'flush with the west wall');
  // A tank floating into the room can still sit west of FLOOR.minX + 1.2; this keeps it on the wall.
  assert.ok(box.minX <= FLOOR.minX + 0.08, 'against the west wall');
  assert.ok(box.maxX < FLOOR.minX + 1.2, 'does not stick far into the room');
  assert.ok(box.minZ > FLOOR.minZ && box.maxZ < FLOOR.maxZ);
  assert.equal(AQUARIUM.facing, Math.PI / 2);
});

test('the aquarium leaves the kitchen, the exit and the nearby plant walkable', () => {
  const box = aquariumFootprint();
  for (const k of KITCHEN) assert.equal(overlaps(box, k, RADIUS), false, 'kitchen');
  const door = { minX: FLOOR.minX - 0.2, maxX: FLOOR.minX + 1.2, minZ: EXIT_DOOR.u - EXIT_DOOR.width / 2, maxZ: EXIT_DOOR.u + EXIT_DOOR.width / 2 };
  assert.equal(overlaps(box, door, RADIUS), false, 'exit door');
  const plant = PLANTS.find((p) => p[0] < -16 && p[1] > 7);
  assert.ok(plant, 'west plant by the exit');
  const r = 0.3 * plant[2];
  const pot = { minX: plant[0] - r, maxX: plant[0] + r, minZ: plant[1] - r, maxZ: plant[1] + r };
  assert.equal(overlaps(box, pot, RADIUS), false, 'plant');
  // A person can still walk the gap between the plant and the tank, the tank and the kitchen,
  // and the tank and the exit door (a 0.32 pad alone is not a walk-through).
  assert.ok(box.minZ - pot.maxZ >= RADIUS * 2, 'gap north of the tank');
  assert.ok(KITCHEN[0].minZ - box.maxZ >= RADIUS * 2, 'gap south of the tank');
  const doorGap = box.minZ >= door.maxZ ? box.minZ - door.maxZ : door.minZ - box.maxZ;
  assert.ok(doorGap >= RADIUS * 2, 'gap to the exit door');
});

test('fish stay inside the tank as they swim', () => {
  for (let i = 0; i < 8; i++) {
    // Fine steps so a swim peak cannot slip between samples.
    for (let t = 0; t <= 40; t += 0.05) {
      const p = fishInTank(t, i);
      assert.ok(Math.abs(p.x) < TANK.innerX, `fish ${i} x at ${t}`);
      assert.ok(p.y > TANK.floor && p.y < TANK.ceiling, `fish ${i} y at ${t}`);
      assert.ok(Math.abs(p.z) < TANK.innerZ, `fish ${i} z at ${t}`);
    }
  }
});
