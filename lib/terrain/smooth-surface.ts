import { SURFACE_MATERIALS, type Heightfield } from "./heightfield";

/**
 * The smooth terrain's surface (docs/terrain-plan.md, stage 2): the
 * heightfield as one mesh instead of one cube per block.
 *
 * - Each cell's top is a quad at its height, split 2 x 2 so materials can
 *   meet at its corners and edges. A vertex carries the share of each
 *   material among the cells at the same height that touch it, so where
 *   grass meets sand the weights run from one to the other across the edge;
 *   the shader turns that into a ragged, natural border (no straight block
 *   edge, no grid).
 * - Where a neighbour is lower, a wall drops to it, each level in the
 *   material of the column's block at that level (stone under grass shows as
 *   stone). Stage 3 replaces these plain walls with shaped cliffs.
 *
 * No three.js here: the bake, the editor's worker and the tests run it.
 */
export type SurfaceMesh = {
  /** Triangles in world space, three vertices each. */
  positions: Float32Array;
  /** Per vertex, -127..127. */
  normals: Int8Array;
  /** Per vertex, the share of each of the four materials (SURFACE_MATERIALS order), 0..255. */
  weights: Uint8Array;
  triangles: number;
};

const SAME = 1e-3;

export function buildSmoothSurface(field: Heightfield): SurfaceMesh {
  const { width, depth, blockSize, height, material } = field;
  const positions: number[] = [];
  const normals: number[] = [];
  const weights: number[] = [];
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= width || z >= depth ? Number.NaN : height[x + width * z]);
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  const world = (gx: number, gy: number, gz: number) => [(gx - halfWidth) * blockSize, gy * blockSize, (gz - halfDepth) * blockSize];

  /** Material shares of the cells at height h among the listed columns. */
  const share = (h: number, cells: Array<[number, number]>) => {
    const counts = [0, 0, 0, 0];
    let total = 0;
    for (const [x, z] of cells) {
      const other = at(x, z);
      if (Number.isNaN(other) || Math.abs(other - h) > SAME) continue;
      counts[material[x + width * z]] += 1;
      total += 1;
    }
    return counts.map((count) => Math.round((count / Math.max(1, total)) * 255));
  };

  const vertex = (point: number[], normal: number[], weight: number[]) => {
    positions.push(point[0], point[1], point[2]);
    normals.push(normal[0], normal[1], normal[2]);
    weights.push(weight[0], weight[1], weight[2], weight[3]);
  };
  const UP = [0, 127, 0];

  for (let z = 0; z < depth; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const h = at(x, z);
      if (Number.isNaN(h)) continue;

      // Top: 3 x 3 vertices over the cell (u, v in 0, 0.5, 1).
      const grid: Array<{ point: number[]; weight: number[] }> = [];
      for (let v = 0; v <= 2; v += 1) {
        for (let u = 0; u <= 2; u += 1) {
          const cells: Array<[number, number]> = [[x, z]];
          const dx = u === 0 ? -1 : u === 2 ? 1 : 0;
          const dz = v === 0 ? -1 : v === 2 ? 1 : 0;
          if (dx) cells.push([x + dx, z]);
          if (dz) cells.push([x, z + dz]);
          if (dx && dz) cells.push([x + dx, z + dz]);
          grid.push({ point: world(x + u / 2, h, z + v / 2), weight: share(h, cells) });
        }
      }
      for (let v = 0; v < 2; v += 1) {
        for (let u = 0; u < 2; u += 1) {
          const a = grid[u + 3 * v], b = grid[u + 1 + 3 * v], c = grid[u + 1 + 3 * (v + 1)], d = grid[u + 3 * (v + 1)];
          // Counter-clockwise seen from above (+y): a, d, c and a, c, b.
          for (const corner of [a, d, c, a, c, b]) vertex(corner.point, UP, corner.weight);
        }
      }

      // Walls down to lower neighbours (and to the bottom at the map's edge is not drawn: nothing sees it).
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const below = at(x + dx, z + dz);
        if (Number.isNaN(below) || below >= h - SAME) continue;
        // The wall's two ends along the cell edge, left to right seen from outside.
        const ex = dx > 0 ? x + 1 : dx < 0 ? x : null;
        const ez = dz > 0 ? z + 1 : dz < 0 ? z : null;
        const ends: Array<[number, number]> = ex !== null
          ? (dx > 0 ? [[ex, z + 1], [ex, z]] : [[ex, z], [ex, z + 1]])
          : (dz > 0 ? [[x, ez!], [x + 1, ez!]] : [[x + 1, ez!], [x, ez!]]);
        const normal = [dx * 127, 0, dz * 127];
        for (let level = Math.floor(below); level < h; level += 1) {
          const y0 = Math.max(below, level), y1 = Math.min(h, level + 1);
          if (y1 - y0 < SAME) continue;
          const one = [0, 0, 0, 0];
          one[field.materialAt(x, level, z)] = 255;
          const p0 = world(ends[0][0], y0, ends[0][1]), p1 = world(ends[1][0], y0, ends[1][1]);
          const p2 = world(ends[1][0], y1, ends[1][1]), p3 = world(ends[0][0], y1, ends[0][1]);
          for (const point of [p0, p1, p2, p0, p2, p3]) vertex(point, normal, one);
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Int8Array(normals),
    weights: new Uint8Array(weights),
    triangles: positions.length / 9,
  };
}

export { SURFACE_MATERIALS };
