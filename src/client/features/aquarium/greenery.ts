import * as THREE from 'three';
import { mesh, toon } from '../../world/toon';
import { AQUARIUM } from './place';

/** Plants, a rock and a little castle, sitting on the gravel. */
export function buildGreenery(): THREE.Group {
  const g = new THREE.Group();
  const y = AQUARIUM.stand + 0.07;
  const leaf = toon('#2d6a4f');
  const leafLite = toon('#52b788');

  const plant = (x: number, z: number, h: number, mat: THREE.Material) => {
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.018, h, 5), leaf, x, y + h / 2, z, false));
    for (let i = 0; i < 4; i++) {
      const blade = mesh(new THREE.SphereGeometry(0.04, 6, 5), mat, x + Math.sin(i * 1.6) * 0.035, y + h * (0.45 + i * 0.12), z + Math.cos(i * 1.6) * 0.025, false);
      blade.scale.set(0.45, 1.3, 0.35);
      g.add(blade);
    }
  };
  plant(-0.36, -0.05, 0.26, leaf);
  plant(0.36, 0.04, 0.2, leafLite);

  const rock = mesh(new THREE.DodecahedronGeometry(0.08, 0), toon('#6c757d'), 0.08, y + 0.05, -0.06);
  rock.scale.set(1.3, 0.7, 1);
  rock.rotation.y = 0.4;
  g.add(rock);

  // A toy castle, cartoon and small, in the back corner toward the wall (-z).
  const stone = toon('#adb5bd');
  g.add(mesh(new THREE.BoxGeometry(0.14, 0.09, 0.09), stone, -0.1, y + 0.045, -0.08));
  g.add(mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.14, 6), stone, -0.16, y + 0.11, -0.08));
  g.add(mesh(new THREE.ConeGeometry(0.04, 0.055, 6), toon('#ef476f'), -0.16, y + 0.2, -0.08, false));
  return g;
}
