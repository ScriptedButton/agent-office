/**
 * The building's extras: toys, holidays and lounge extras, off until ⚙️ Settings turns them on.
 * While they're off this hides them, puts their colliders out of the way, and lets go of whatever
 * you were doing with one.
 */
import * as THREE from 'three';
import { ASHTRAY, BALCONY, GOLF_HOLE, GOLF_TEE } from '../../../shared/layout';
import { isExtraKind } from '../../../shared/extras';
import { ROOF } from '../../../shared/rooftop';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import type { Collider, Interactable } from '../../world/types';

export type ExtrasParts = Pick<Parts, 'dog' | 'jukebox' | 'golf' | 'hoops' | 'cars' | 'smoking' | 'cabinet' | 'travel' | 'views' | 'stage'>;

/** Registers hiding and showing the extras as the building's setting changes. */
export function installExtras(ctx: Ctx, parts: ExtrasParts) {
  const held = new Set<Collider>();
  const golfBits: THREE.Object3D[] = [];
  let collected = false;

  const on = () => store.extras.on;

  function collectGolf() {
    if (collected) return;
    collected = true;
    const box = new THREE.Box3();
    const consider = (root: THREE.Object3D) => {
      root.updateWorldMatrix(true, true);
      root.traverse((o) => {
        if (o === root || !(o as THREE.Mesh).isMesh) return;
        box.setFromObject(o);
        if (box.isEmpty()) return;
        // Only a mesh that sits wholly on the tee or the hole: a merged street mesh is bigger than that.
        // The docs bookshelf stands just inside the south wall, so the tee's box starts on the balcony.
        const tee = box.min.x > GOLF_TEE.x - 2.2 && box.max.x < GOLF_TEE.x + 2.2 && box.min.z > BALCONY.minZ && box.max.z < GOLF_TEE.z + 2.2 && box.min.y > -0.4 && box.max.y < 2.4;
        const hole = box.min.x > -17 && box.max.x < 10 && box.min.z > 33 && box.max.z < GOLF_HOLE.z + 18 && box.max.y < 10;
        if (tee || hole) golfBits.push(o);
      });
    };
    consider(ctx.office.group);
  }

  function mark(list: readonly Interactable[], extrasOn: boolean) {
    for (const it of list) if (isExtraKind(it.kind)) it.off = !extrasOn;
  }

  function hold(c: Collider, extrasOn: boolean) {
    if (extrasOn) {
      if (held.delete(c)) c.off = false;
    } else if (!c.off) {
      c.off = true;
      held.add(c);
    }
  }

  function holdKnown(extrasOn: boolean) {
    const office = ctx.office;
    hold(office.cabinet.collider, extrasOn);
    hold(office.jukebox.collider, extrasOn);
    for (const c of office.hoop.colliders) hold(c, extrasOn);
    for (const car of office.cars.cars) for (const c of car.colliders) hold(c, extrasOn);
    for (const c of office.colliders) {
      const x = (c.minX + c.maxX) / 2;
      const z = (c.minZ + c.maxZ) / 2;
      const ash = Math.hypot(x - ASHTRAY.x, z - ASHTRAY.z) < 0.4;
      const bag = Math.hypot(x - GOLF_TEE.bag.x, z - GOLF_TEE.bag.z) < 0.5;
      const hole = x > -17 && x < 10 && z > 33 && z < GOLF_HOLE.z + 18;
      if (ash || bag || hole) hold(c, extrasOn);
    }
  }

  function show(obj: THREE.Object3D | null | undefined, extrasOn: boolean) {
    if (obj) obj.visible = extrasOn;
  }

  function apply() {
    const extrasOn = on();
    const office = ctx.office;
    collectGolf();
    mark(office.interactables, extrasOn);
    for (const list of ctx.usables.lists()) mark(list, extrasOn);
    holdKnown(extrasOn);

    show(office.cabinet.group, extrasOn);
    show(office.jukebox.group, extrasOn);
    show(office.hoop.group, extrasOn);
    show(office.cars.group, extrasOn);
    show(parts.hoops.ball.group, extrasOn);
    show(parts.golf.balls.group, extrasOn);
    for (const bit of golfBits) bit.visible = extrasOn;

    const machine = office.group.getObjectByName('coffee_machine');
    show(machine, extrasOn);
    office.group.traverse((o) => {
      const kind = (o.userData.interact as Interactable | undefined)?.kind;
      if (kind === 'smoke') o.visible = extrasOn;
      // The balcony's smoke-break sign, which isn't the ashtray itself.
      if ((o as THREE.Mesh).isMesh && Math.abs(o.position.x + 6.5) < 0.05 && Math.abs(o.position.z - (ASHTRAY.z - 0.5)) < 2 && o.position.y > 2) o.visible = extrasOn;
    });

    const inOffice = ctx.inOffice();
    parts.dog.root.visible = extrasOn && inOffice && !!store.dog;
    parts.stage.holiday.group.visible = extrasOn && inOffice && !ctx.upTop();
    parts.jukebox.playJukebox();
    parts.views.dressUp();

    if (!extrasOn) {
      parts.smoking.stop();
      parts.cabinet.stop();
      if (parts.hoops.holding()) parts.hoops.dropBall();
      if (parts.cars.driver.active) parts.cars.getOut(true);
      if (store.floor === ROOF) {
        const floor = store.floors.find((f) => !f.cloning)?.id;
        if (floor) parts.travel.ride(floor);
      }
    }
  }

  store.on('extras', apply);
  store.on('map', apply);
  store.on('floor', apply);
  store.on('dog', apply);
  store.on('theme', apply);
  // The ball and the cars put themselves back in view each frame, so hold them hidden while extras are off.
  ctx.ticks.add('world', () => {
    if (store.extras.on) return;
    parts.hoops.ball.group.visible = false;
    parts.hoops.ball.interactable.off = true;
    parts.golf.balls.group.visible = false;
    ctx.office.tee.ball.visible = false;
    ctx.office.cars.group.visible = false;
  });
  apply();
}
