import { BLOCK_IDS, isRenderableBlock } from "@/lib/world/block-registry";
import { getTerrainSurfaceAt } from "@/lib/world/surface-query";
import type { VoxelWorld } from "@/lib/world/voxel-world";

/**
 * The terrain as height and material per grid cell (docs/terrain-plan.md,
 * stage 1, variant A). The map is still built from blocks; this reads them:
 *
 * - the height of each column's top surface (a half slab gives half a block);
 * - the material of that top;
 * - the material at any level of a column (`materialAt`), so a cliff knows
 *   there is stone under the grass.
 *
 * Blocks hanging in the air (an air gap under a solid block) are not part of
 * a heightfield: the column's top is all that counts, and they are counted as
 * overhangs so the editor can say so.
 */

/** The terrain materials of the smooth terrain, in shader order. */
export const SURFACE_MATERIALS = ["grass", "dirt", "sand", "stone"] as const;
export type SurfaceMaterial = (typeof SURFACE_MATERIALS)[number];

/** Each block's terrain material: the four materials stand in for the blocks that look like them. */
const MATERIAL_OF_BLOCK: Record<number, number> = {
  [BLOCK_IDS.Ground]: 0,
  [BLOCK_IDS.ZoneGround]: 0,
  [BLOCK_IDS.Dirt]: 1,
  [BLOCK_IDS.Path]: 1,
  [BLOCK_IDS.PathDirt]: 1,
  [BLOCK_IDS.WoodPlanks]: 1,
  [BLOCK_IDS.Sand]: 2,
  [BLOCK_IDS.Riverbed]: 2,
  [BLOCK_IDS.Stone]: 3,
  [BLOCK_IDS.MossyStone]: 3,
};

/** Index into SURFACE_MATERIALS for a block; blocks with no look of their own count as dirt. */
export const surfaceMaterialOf = (blockId: number) => MATERIAL_OF_BLOCK[blockId] ?? 1;

export type Heightfield = {
  width: number;
  depth: number;
  /** Lowest layer of the world, for the bottom of walls. */
  minY: number;
  blockSize: number;
  /** Per column (x + width * z): height of the top surface in blocks (grid y), NaN where the column is empty. */
  height: Float32Array;
  /** Per column: index into SURFACE_MATERIALS of the top. */
  material: Uint8Array;
  /** Columns that have a block hanging over air. */
  overhangs: number;
  /** Material index of the block at a level of a column (for walls); the top's where the level is air. */
  materialAt: (x: number, y: number, z: number) => number;
};

export function readHeightfield(world: VoxelWorld): Heightfield {
  const { width, depth, minY, height: levels, blockSize } = world.config;
  const height = new Float32Array(width * depth).fill(Number.NaN);
  const material = new Uint8Array(width * depth);
  let overhangs = 0;
  for (let z = 0; z < depth; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = x + width * z;
      const surface = getTerrainSurfaceAt(world, x, z);
      if (!surface.valid) continue;
      height[index] = surface.surfaceY / blockSize;
      material[index] = surfaceMaterialOf(surface.blockId);
      // An overhang: air somewhere under the top, with a block under that air.
      let air = false;
      for (let y = surface.grid.y - 1; y >= minY; y -= 1) {
        const solid = isRenderableBlock(world.getBlock(x, y, z));
        if (!solid) air = true;
        else if (air) {
          overhangs += 1;
          break;
        }
      }
    }
  }
  const maxY = minY + levels - 1;
  return {
    width, depth, minY, blockSize, height, material, overhangs,
    materialAt(x, y, z) {
      const level = Math.min(maxY, Math.max(minY, Math.floor(y)));
      const blockId = world.getBlock(x, level, z);
      return isRenderableBlock(blockId) ? surfaceMaterialOf(blockId) : material[x + width * z];
    },
  };
}
