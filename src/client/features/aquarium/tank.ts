import * as THREE from 'three';
import { mesh, toon } from '../../world/toon';
import { seeThrough } from './glass';
import { AQUARIUM } from './place';

const GRAVEL = ['#e9c46a', '#f4a261', '#d4a373', '#cdb4db', '#fff1c9'];
const FRAME = '#2b2d42';

export interface TankShell {
  group: THREE.Group;
  /** Local y of the water surface, for bubbles. */
  waterTop: number;
}

/** Glass panes, water, gravel bed and a dark hood. Built facing +z, sitting on the stand. */
export function buildTank(): TankShell {
  const g = new THREE.Group();
  const { width: W, depth: D, stand } = AQUARIUM;
  const tankH = AQUARIUM.height - stand - 0.08;
  const y0 = stand;
  const frame = toon(FRAME);
  const glassH = tankH - 0.08;
  const glassY = y0 + tankH / 2;
  const glass = seeThrough('#d7f3ff', 0.2);
  const paneT = 0.012;

  // Frame: a rim the tank sits on, a rim under the hood, and posts at the corners.
  g.add(mesh(new THREE.BoxGeometry(W, 0.04, D), frame, 0, y0 + 0.02, 0));
  g.add(mesh(new THREE.BoxGeometry(W, 0.05, D), frame, 0, y0 + tankH - 0.025, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.04, tankH, 0.04), frame, sx * (W / 2 - 0.02), y0 + tankH / 2, sz * (D / 2 - 0.02)));
    }
  }

  // Four panes, open at the top, so the water line and the fish read from the room.
  const pane = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, glassH, d), glass);
    m.position.set(x, glassY, z);
    m.renderOrder = 3;
    m.castShadow = false;
    m.receiveShadow = false;
    g.add(m);
  };
  pane(W - 0.08, paneT, 0, D / 2 - 0.026);
  pane(W - 0.08, paneT, 0, -(D / 2 - 0.026));
  pane(paneT, D - 0.08, W / 2 - 0.026, 0);
  pane(paneT, D - 0.08, -(W / 2 - 0.026), 0);

  // A painted back so fish show against the office wall, just inside the rear pane.
  const back = mesh(new THREE.BoxGeometry(W - 0.1, glassH - 0.02, 0.01), toon('#1a6b7a'), 0, glassY, -(D / 2 - 0.04), false);
  g.add(back);

  const gravelTop = y0 + 0.07;
  g.add(mesh(new THREE.BoxGeometry(W - 0.1, 0.035, D - 0.1), toon('#c4a574'), 0, y0 + 0.05, 0, false));

  let seed = 17;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 36; i++) {
    const pebble = mesh(
      new THREE.SphereGeometry(0.018 + rand() * 0.016, 6, 5),
      toon(GRAVEL[i % GRAVEL.length]),
      (rand() - 0.5) * (W - 0.2),
      gravelTop,
      (rand() - 0.5) * (D - 0.18),
      false,
    );
    pebble.scale.y = 0.55;
    g.add(pebble);
  }

  const waterBottom = gravelTop + 0.01;
  const waterTop = y0 + tankH - 0.12;
  const waterH = waterTop - waterBottom;
  const water = new THREE.Mesh(new THREE.BoxGeometry(W - 0.12, waterH, D - 0.12), seeThrough('#2ec4d6', 0.38, THREE.FrontSide));
  water.position.set(0, waterBottom + waterH / 2, 0);
  water.renderOrder = 1;
  water.castShadow = false;
  g.add(water);

  const surface = new THREE.Mesh(new THREE.BoxGeometry(W - 0.13, 0.012, D - 0.13), seeThrough('#9bf6ff', 0.55));
  surface.position.set(0, waterTop, 0);
  surface.renderOrder = 2;
  surface.castShadow = false;
  g.add(surface);

  const hoodY = y0 + tankH + 0.04;
  g.add(mesh(new THREE.BoxGeometry(W + 0.04, 0.08, D + 0.04), toon('#343a40'), 0, hoodY, 0));
  g.add(mesh(new THREE.BoxGeometry(W - 0.16, 0.02, 0.08), toon('#ffe08a', { emissive: '#ffe08a' }), 0, hoodY - 0.05, 0.04, false));

  return { group: g, waterTop };
}
