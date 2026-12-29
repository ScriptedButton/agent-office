import test from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_DOOR, FLOOR, PLANTS } from '../src/shared/layout.js';
import { AQUARIUM, aquariumFootprint, fishInTank, TANK } from '../src/client/features/aquarium/place.js';

/** Same as the player's body in player/collide.ts. */
const RADIUS = 0.32;

/** Kitchen colliders from world/kitchen.ts: the counter, then the fridge. */
const KITCHEN = [
  { minX: -14.5, maxX: -9.5, minZ: 9.2, maxZ: 10.2 },
  { minX: -9.35, maxX: -8.25, minZ: 9.2, maxZ: 10.2 },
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

test('the aquarium clears the wall and its baseboard, hood and stand top included', () => {
  // The baseboard stands 0.02 proud of the wall (shell.ts), and the hood and the stand's top slab
  // are 0.04 deeper than the tank, so their backs must stay in front of both.
  const OVERHANG = 0.02;
  const BASEBOARD = 0.02;
  const back = AQUARIUM.x - (AQUARIUM.depth + 2 * OVERHANG) / 2;
  assert.ok(back >= FLOOR.minX + BASEBOARD, `back of the hood at ${back}, wall at ${FLOOR.minX}`);
});

test('the aquarium leaves the kitchen, the exit and the nearby plant walkable', () => {
  const box = aquariumFootprint();
  for (const k of KITCHEN) assert.equal(overlaps(box, k, RADIUS), false, 'kitchen');
  const door = { minX: FLOOR.minX - 0.2, maxX: FLOOR.minX + 1.2, minZ: EXIT_DOOR.u - EXIT_DOOR.width / 2, maxZ: EXIT_DOOR.u + EXIT_DOOR.width / 2 };
  assert.equal(overlaps(box, door, RADIUS), false, 'exit door');
  const plant = PLANTS.find((p) => p[0] < FLOOR.minX + 2 && p[1] > 6);
  assert.ok(plant, 'west plant by the exit');
  const r = 0.3 * plant[2];
  const pot = { minX: plant[0] - r, maxX: plant[0] + r, minZ: plant[1] - r, maxZ: plant[1] + r };
  assert.equal(overlaps(box, pot), false, 'plant');
  // The plant and the counter's end are tucked against the tank, so only the gap to the exit door is a walk-through.
  assert.ok(box.minZ - pot.maxZ >= 0.15, 'gap north of the tank');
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
