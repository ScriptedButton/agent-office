import * as THREE from 'three';
import { model, paintModel, palette } from './models';
import { toon } from './toon';
import type { Collider, Interactable } from './types';
import type { Fixture } from './office/fixture';

// The kitchen corner against the south wall, modelled in Blender (blender/scripts/build_kitchen.py): a
// counter with a wooden top and a sink under the window, a chunky espresso machine (E at it pours you
// a cup, see main.ts) and a round-shouldered retro fridge with notes stuck on it.

export interface Kitchen {
  group: THREE.Group;
  colliders: Collider[];
  /** The coffee machine: E at it for a minute of quicker feet and higher jumps. */
  interactable: Interactable;
}

/** Every material in kitchen.glb by name: the old code-built kitchen's colors, and the office's wood for the top. */
const COLORS: Record<string, string> = {
  Cabinet: '#8ecae6',
  Wood: '#c98b5a',
  Chrome: '#adb5bd',
  Dark: '#343a40',
  White: '#ffffff',
  Fridge: '#f8f9fa',
  Note: '#ffd166',
  Memo: '#bde0fe',
  Red: '#ef476f',
};

export function buildKitchen(): Kitchen {
  const group = new THREE.Group();
  const interactable: Interactable = { kind: 'coffee', x: -13.2, z: 8.4, radius: 1.4 };
  const kitchen = model('kitchen');
  if (kitchen) {
    const paint = palette(COLORS);
    // The machine's little light glows, as the old one did.
    paintModel(kitchen.scene, (name) => (name === 'Glow' ? toon('#ef476f', { emissive: '#ef476f' }) : paint(name)));
    group.add(kitchen.scene);
    // Only the machine pours a coffee: a look at the counter or the fridge doesn't.
    const machine = kitchen.scene.getObjectByName('coffee_machine');
    if (machine) machine.userData.interact = interactable;
  }
  // Modelled facing +z like everything else; against the south wall it turns round to face into the
  // room, which puts the machine at x -13.2 and the fridge at x -8.8.
  group.position.set(-12.0, 0, 9.7);
  group.rotation.y = Math.PI;
  const colliders: Collider[] = [
    { minX: -14.5, maxX: -9.5, minZ: 9.2, maxZ: 10.2, top: 1.03 },
    { minX: -9.35, maxX: -8.25, minZ: 9.2, maxZ: 10.2, top: 2.2 },
  ];
  return { group, colliders, interactable };
}

/** The kitchen corner: the counter, the coffee machine and the fridge. */
export const kitchen: Fixture = (site) => {
  const built = buildKitchen();
  // Counter, coffee machine and fridge, in front of the south wall.
  site.wall('south', -12.0, 0.55, 5.1, 1.1);
  site.wall('south', -13.2, 0.9, 0.6, 1.8);
  site.wall('south', -8.8, 1.1, 1.1, 2.2);
  return { group: built.group, colliders: built.colliders, interactables: [built.interactable] };
};
