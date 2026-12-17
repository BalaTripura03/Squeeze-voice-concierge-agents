import { GOLF_COURSE_PACK } from './golf_course.ts';
import { GOLF_ENTERTAINMENT_PACK } from './golf_entertainment.ts';
import { PRIVATE_DINING_PACK } from './private_dining.ts';
import type { VenuePack } from './types.ts';

export const VENUE_PACKS: Record<string, VenuePack> = {
  golf_course: GOLF_COURSE_PACK,
  golf_entertainment: GOLF_ENTERTAINMENT_PACK,
  private_dining: PRIVATE_DINING_PACK,
};

export function getPack(packId: string): VenuePack {
  return VENUE_PACKS[packId] ?? GOLF_COURSE_PACK;
}

export function getAllVerticalTerms(): string[] {
  return Object.values(VENUE_PACKS).flatMap((p) => p.verticalTerms);
}

export { GOLF_COURSE_PACK, GOLF_ENTERTAINMENT_PACK, PRIVATE_DINING_PACK };
