import * as THREE from 'three';
import { toon } from '../../world/toon';

/**
 * See-through toon for glass, water and bubbles. Cloned so depthWrite and outline stay local:
 * a cached toon material must keep writing depth for the rest of the office.
 */
export function seeThrough(color: THREE.ColorRepresentation, opacity: number, side: THREE.Side = THREE.DoubleSide): THREE.MeshToonMaterial {
  const m = toon(color, { transparent: true, opacity }).clone();
  m.transparent = true;
  m.opacity = opacity;
  m.depthWrite = false;
  m.side = side;
  m.userData.outlineParameters = { visible: false };
  return m;
}
