import * as THREE from 'three';
import { mesh } from '../../world/toon';
import { seeThrough } from './glass';
import { AQUARIUM } from './place';

const BUBBLE = seeThrough('#ffffff', 0.62);

export interface Bubbles {
  group: THREE.Group;
  update(t: number, still: boolean): void;
}

/** A few bubbles rising from the gravel to the surface. */
export function buildBubbles(waterTop: number): Bubbles {
  const group = new THREE.Group();
  const n = 12;
  const bits = Array.from({ length: n }, (_, i) => {
    const b = mesh(new THREE.SphereGeometry(0.012 + (i % 3) * 0.005, 6, 5), BUBBLE, 0, 0, 0, false);
    b.renderOrder = 2;
    group.add(b);
    return b;
  });
  const floor = AQUARIUM.stand + 0.1;

  const bubbles: Bubbles = {
    group,
    update(t, still) {
      bits.forEach((b, i) => {
        const speed = 0.18 + (i % 4) * 0.04;
        const k = still ? (i / n) * 0.7 : ((t * speed + i * 0.17) % 1);
        const x = -0.22 + (i % 5) * 0.1;
        const z = -0.04 + ((i * 3) % 5) * 0.018;
        b.position.set(x, floor + k * (waterTop - floor - 0.02), z);
        b.scale.setScalar(0.7 + k * 0.55);
        b.visible = k < 0.98;
      });
    },
  };
  bubbles.update(0, false);
  return bubbles;
}
