import type { Ctx } from '../../core/context';

/**
 * The office aquarium: fish and bubbles on the west wall. The tank itself is a floor fixture
 * (world.ts); this keeps the swim still when the player asked for less motion.
 */
export function installAquarium(ctx: Ctx) {
  ctx.ticks.add('world', () => {
    ctx.office.aquarium.still = ctx.reduceMotion.matches;
  });
}
