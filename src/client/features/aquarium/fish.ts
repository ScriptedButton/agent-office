import * as THREE from 'three';
import { mesh, toon } from '../../world/toon';
import { AQUARIUM, fishInTank } from './place';

const COLORS = ['#ef476f', '#ffd166', '#4cc9f0', '#f4a261', '#80ed99', '#c77dff', '#ff9f1c', '#90e0ef'];

export interface FishSchool {
  group: THREE.Group;
  update(t: number, still: boolean): void;
}

/** Cartoon fish facing +z: nose forward, tail behind, an eye on each side. */
function makeFish(color: string, scale: number): THREE.Group {
  const g = new THREE.Group();
  const skin = toon(color);
  const body = mesh(new THREE.SphereGeometry(0.048, 8, 6), skin, 0, 0, 0.01, false);
  body.scale.set(0.7, 0.82, 1.45);
  g.add(body);
  const tail = mesh(new THREE.ConeGeometry(0.034, 0.062, 5), skin, 0, 0, -0.078, false);
  tail.rotation.x = -Math.PI / 2;
  g.add(tail);
  const fin = mesh(new THREE.SphereGeometry(0.02, 6, 5), skin, 0, 0.028, -0.01, false);
  fin.scale.set(0.35, 1.1, 0.7);
  g.add(fin);
  for (const sx of [-1, 1]) {
    g.add(mesh(new THREE.SphereGeometry(0.011, 6, 5), toon('#fffaf3'), sx * 0.028, 0.012, 0.048, false));
    g.add(mesh(new THREE.SphereGeometry(0.006, 6, 5), toon('#2b2d42'), sx * 0.034, 0.012, 0.054, false));
  }
  g.scale.setScalar(scale);
  return g;
}

/** Eight cartoon fish that loop through the tank, nose toward the way they swim. */
export function buildFish(): FishSchool {
  const group = new THREE.Group();
  const fish = COLORS.map((c, i) => {
    const f = makeFish(c, 0.78 + (i % 3) * 0.08);
    group.add(f);
    return f;
  });

  const school: FishSchool = {
    group,
    update(t, still) {
      const time = still ? 0 : t;
      fish.forEach((f, i) => {
        const p = fishInTank(time, i);
        const ahead = fishInTank(time + 0.08, i);
        f.position.set(p.x, AQUARIUM.stand + p.y, p.z);
        f.rotation.y = Math.atan2(ahead.x - p.x, ahead.z - p.z);
        f.rotation.z = Math.sin(time * 6 + i) * 0.1;
      });
    },
  };
  school.update(0, false);
  return school;
}
