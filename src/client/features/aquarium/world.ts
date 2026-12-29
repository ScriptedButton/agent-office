import * as THREE from 'three';
import { mergeByMaterial } from '../../world/toon';
import type { Collider } from '../../world/types';
import type { Fixture } from '../../world/office/fixture';
import { buildBubbles } from './bubbles';
import { buildFish } from './fish';
import { buildGreenery } from './greenery';
import { AQUARIUM, aquariumFootprint } from './place';
import { buildStand } from './stand';
import { buildTank } from './tank';

export interface AquariumView {
  group: THREE.Group;
  collider: Collider;
  /** Freeze the swim when the player asked for less motion. */
  still: boolean;
  update(t: number): void;
}

/** Wooden stand, glass tank, fish, plants and bubbles. Faces into the room from the west wall. */
export function buildAquarium(): AquariumView {
  const group = new THREE.Group();
  group.name = 'aquarium';
  const stand = buildStand();
  const tank = buildTank();
  const greens = buildGreenery();
  const fish = buildFish();
  const bubbles = buildBubbles(tank.waterTop);
  group.add(mergeByMaterial(stand), tank.group, greens, fish.group, bubbles.group);
  group.position.set(AQUARIUM.x, 0, AQUARIUM.z);
  group.rotation.y = AQUARIUM.facing;

  const box = aquariumFootprint();
  const collider: Collider = { minX: box.minX, maxX: box.maxX, minZ: box.minZ, maxZ: box.maxZ, top: AQUARIUM.height };

  const view: AquariumView = {
    group,
    collider,
    still: false,
    update(t) {
      fish.update(t, view.still);
      bubbles.update(t, view.still);
    },
  };
  return view;
}

declare module '../../world/types' {
  interface OfficeHandles {
    /** The aquarium on the west wall (see features/aquarium). */
    aquarium: AquariumView;
  }
}

/** The aquarium, on the west wall between the exit plant and the kitchen. */
export const aquarium: Fixture<'aquarium'> = (site) => {
  const built = buildAquarium();
  site.wall('west', AQUARIUM.z, AQUARIUM.height / 2, AQUARIUM.width, AQUARIUM.height);
  return {
    group: built.group,
    colliders: [built.collider],
    update: (t) => built.update(t),
    handle: { aquarium: built },
  };
};
