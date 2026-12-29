import * as THREE from 'three';
import { mesh, roundedBox, toon } from '../../world/toon';
import { AQUARIUM } from './place';

const WOOD = '#9c6644';
const WOOD_DARK = '#7f5539';
const INK = '#2b2d42';

/** A wooden cabinet the tank sits on, door and knob facing +z (into the room). */
export function buildStand(): THREE.Group {
  const g = new THREE.Group();
  const { width: W, depth: D, stand: H } = AQUARIUM;
  const wood = toon(WOOD);
  const dark = toon(WOOD_DARK);
  const bodyH = H - 0.1;
  g.add(mesh(roundedBox(W - 0.02, bodyH, D - 0.02, 0.04), wood, 0, 0.06 + bodyH / 2, 0));
  // Top slab: its upper face is AQUARIUM.stand, so the tank sits flush on it.
  g.add(mesh(roundedBox(W + 0.04, 0.06, D + 0.04, 0.02), dark, 0, H - 0.03, 0));
  g.add(mesh(roundedBox(W - 0.08, 0.08, D - 0.06, 0.02), dark, 0, 0.08, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.08, 8), toon(INK), sx * (W / 2 - 0.08), 0.04, sz * (D / 2 - 0.08)));
    }
  }
  const doorZ = D / 2 - 0.005;
  g.add(mesh(roundedBox(W * 0.46, bodyH * 0.52, 0.025, 0.02), dark, 0, 0.12 + bodyH * 0.32, doorZ, false));
  g.add(mesh(new THREE.SphereGeometry(0.028, 8, 6), toon('#e9c46a'), W * 0.14, 0.12 + bodyH * 0.32, doorZ + 0.02, false));
  return g;
}
