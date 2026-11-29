import { BLOCK_IDS, isRenderableBlock } from "@/lib/world/block-registry";

/**
 * The terrain as one continuous body (docs/terrain-plan.md): blocks of rock,
 * earth and sand placed next to each other become one surface, with no
 * cubes and no seams, in the editor while you build and in the baked world.
 *
 * How (surface nets on a finer grid):
 * 1. Every block is sampled at 2 x 2 x 2 points: 1 inside a block, 0 in air.
 * 2. The samples are blurred a little, so corners and edges round off while
 *    flat faces stay exactly on the block's face (the shape is the blocks').
 * 3. Rock gets a little world-space noise, so its faces are uneven, and the
 *    unevenness runs across blocks: neighbouring rock reads as one rock.
 * 4. Where the blurred value crosses one half, the surface is: one vertex in
 *    every small cell it passes through, joined into quads.
 * 5. Each vertex takes the materials of the blocks around it, so where rock
 *    meets earth the two blend on the surface.
 *
 * Built per chunk, so an edit rebuilds only its chunk (and neighbours when
 * near their edge). No three.js here: editor, bake and tests all run it.
 */

/** What the generator reads; a VoxelWorld is one. */
export type RockBlockSource = {
  config: { width: number; depth: number; minY: number; height: number; blockSize: number; chunkSize: number };
  getBlock: (x: number, y: number, z: number) => number;
};

export type RockSurfaceMesh = {
  /** Triangles in world space, three vertices each. */
  positions: Float32Array;
  /** Per vertex, -127..127. */
  normals: Int8Array;
  /** Per vertex, the share of grass, dirt, sand and stone (0..255). */
  weights: Uint8Array;
  triangles: number;
};

/** Grass, dirt, sand, stone: the surface's materials, in shader order. Blocks map to the one they look like. */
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
export const materialOfBlock = (blockId: number) => MATERIAL_OF_BLOCK[blockId] ?? 1;

/** Blocks the body is made of. The loader platform keeps its own look (it moves on the landing page). */
export const isBodyBlock = (blockId: number) => blockId !== BLOCK_IDS.LoaderOrigin && isRenderableBlock(blockId);

/** Samples per block along each axis. */
const R = 3;
/** Rock is laid in horizontal layers this thick (blocks), each sticking out or sitting back: ledges, like a cliff. */
const LAYER = 0.5;
/** How far a layer sticks out of or sits back into a rock wall, in blocks (each way). */
const LAYER_DEPTH = 0.32;
/** Fine unevenness on rock, and on earth and sand. */
const ROCK_NOISE = 0.1;
const SOFT_NOISE = 0.05;

function hash3(x: number, y: number, z: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in 3D, 0..1. */
function noise3(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(ix + dx, iy + dy, iz + dz);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), sx), lerp(c(0, 1, 0), c(1, 1, 0), sx), sy),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), sx), lerp(c(0, 1, 1), c(1, 1, 1), sx), sy),
    sz,
  );
}

/** Builds the body's surface for one chunk. */
export function buildRockSurfaceChunk(source: RockBlockSource, chunkX: number, chunkZ: number): RockSurfaceMesh {
  const { width, depth, minY, height, blockSize, chunkSize } = source.config;
  const maxY = minY + height;
  function blockAtRaw(bx: number, by: number, bz: number): number {
    if (by < minY) return BLOCK_IDS.Stone;
    if (by >= maxY) return BLOCK_IDS.Air;
    // Past the map's edge the edge column carries on: no walls along the border.
    const x = Math.min(width - 1, Math.max(0, bx)), z = Math.min(depth - 1, Math.max(0, bz));
    return source.getBlock(x, by, z);
  }
  // Sample range: the chunk's samples, plus 3 on every side (blur, and the cells on the chunk's edge).
  const PAD = 3;
  const sx0 = chunkX * chunkSize * R - PAD, sx1 = (chunkX + 1) * chunkSize * R + PAD;
  const sz0 = chunkZ * chunkSize * R - PAD, sz1 = (chunkZ + 1) * chunkSize * R + PAD;
  // Only the heights where the surface can be: below the lowest air every column is solid, above the highest block empty.
  let lowestAir = maxY, highestBlock = minY - 1;
  for (let bz = Math.floor(sz0 / R) - 1; bz <= Math.floor(sz1 / R) + 1; bz += 1) {
    for (let bx = Math.floor(sx0 / R) - 1; bx <= Math.floor(sx1 / R) + 1; bx += 1) {
      for (let by = minY; by < maxY; by += 1) {
        const body = isBodyBlock(blockAtRaw(bx, by, bz));
        if (!body && by < lowestAir) lowestAir = by;
        if (body && by > highestBlock) highestBlock = by;
      }
    }
  }
  const sy0 = Math.max(minY, lowestAir - 1) * R - PAD, sy1 = Math.min(maxY, highestBlock + 2) * R + PAD;
  const nx = sx1 - sx0, ny = sy1 - sy0, nz = sz1 - sz0;
  const index = (i: number, j: number, k: number) => i + nx * (j + ny * k);

  // 1. Occupancy, and how much of it is rock (for the ledges).
  const blockAt = blockAtRaw;
  const solid = new Float32Array(nx * ny * nz);
  const rock = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k += 1) {
    const bz = Math.floor((sz0 + k) / R);
    for (let j = 0; j < ny; j += 1) {
      const by = Math.floor((sy0 + j) / R);
      for (let i = 0; i < nx; i += 1) {
        const block = blockAt(Math.floor((sx0 + i) / R), by, bz);
        if (!isBodyBlock(block)) continue;
        solid[index(i, j, k)] = 1;
        if (materialOfBlock(block) === 3) rock[index(i, j, k)] = 1;
      }
    }
  }

  // 2. Blur: a 3-sample box along each axis.
  const blur = (field: Float32Array): Float32Array => {
    let from: Float32Array = field, to: Float32Array = new Float32Array(field.length);
    // One pass per axis: [stride, size along the axis]. Past the ends a sample repeats itself.
    for (let axis = 0; axis < 3; axis += 1) {
      const stride = axis === 0 ? 1 : axis === 1 ? nx : nx * ny;
      let p = 0;
      for (let k = 0; k < nz; k += 1) {
        for (let j = 0; j < ny; j += 1) {
          for (let i = 0; i < nx; i += 1, p += 1) {
            const at = axis === 0 ? i : axis === 1 ? j : k;
            const size = axis === 0 ? nx : axis === 1 ? ny : nz;
            const here = from[p];
            to[p] = ((at > 0 ? from[p - stride] : here) + here + (at < size - 1 ? from[p + stride] : here)) / 3;
          }
        }
      }
      [from, to] = [to, from];
    }
    return from;
  };
  const density = blur(solid);
  const rockiness = blur(rock);

  // 3. Unevenness, mostly on rock, in world space so it runs across blocks and chunks.
  for (let k = 0; k < nz; k += 1) {
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const at = index(i, j, k);
        const d = density[at];
        if (d <= 0.02 || d >= 0.98) continue;
        const gx = (sx0 + i + 0.5) / R, gy = (sy0 + j + 0.5) / R, gz = (sz0 + k + 0.5) / R;
        const fine = noise3(gx * 2.1 + 11, gy * 2.7, gz * 2.1) - 0.5;
        density[at] = d + fine * (SOFT_NOISE + (ROCK_NOISE - SOFT_NOISE) * rockiness[at]);
      }
    }
  }

  // 4. Surface nets: a vertex per small cell (between 8 samples) the surface passes through.
  const cellIndex = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const vertexOf = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const verts: number[] = [];
  const vertNormals: number[] = [];
  const cornerOffset = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const values = new Float64Array(8);
  for (let k = 0; k < nz - 1; k += 1) {
    for (let j = 0; j < ny - 1; j += 1) {
      for (let i = 0; i < nx - 1; i += 1) {
        const base = index(i, j, k);
        let inside = 0;
        for (let c = 0; c < 8; c += 1) {
          values[c] = density[base + cornerOffset[c]] - 0.5;
          if (values[c] > 0) inside += 1;
        }
        if (inside === 0 || inside === 8) continue;

        // Average of the crossings on the cell's 12 edges.
        let cx = 0, cy = 0, cz = 0, crossings = 0;
        for (let c = 0; c < 8; c += 1) {
          for (const axis of [1, 2, 4]) {
            if (c & axis) continue;
            const a = values[c], b = values[c | axis];
            if ((a > 0) === (b > 0)) continue;
            const t = a / (a - b);
            cx += (c & 1) + (axis === 1 ? t : 0);
            cy += ((c >> 1) & 1) + (axis === 2 ? t : 0);
            cz += ((c >> 2) & 1) + (axis === 4 ? t : 0);
            crossings += 1;
          }
        }
        cx /= crossings;
        cy /= crossings;
        cz /= crossings;
        // Gradient across the cell, for a smooth normal (out of the body).
        const gx = (values[1] + values[3] + values[5] + values[7]) - (values[0] + values[2] + values[4] + values[6]);
        const gy = (values[2] + values[3] + values[6] + values[7]) - (values[0] + values[1] + values[4] + values[5]);
        const gz = (values[4] + values[5] + values[6] + values[7]) - (values[0] + values[1] + values[2] + values[3]);
        const length = Math.hypot(gx, gy, gz) || 1;
        vertexOf[cellIndex(i, j, k)] = verts.length / 3;
        // Sample coordinates are at sample centres: sample s sits at (s + 0.5) / R in grid units.
        let vx = (sx0 + i + 0.5 + cx) / R;
        const vy = (sy0 + j + 0.5 + cy) / R;
        let vz = (sz0 + k + 0.5 + cz) / R;
        const nX = -gx / length, nY = -gy / length, nZ = -gz / length;
        // Rock walls: horizontal layers, each pushed out or in by its own amount, sideways only, so walls get
        // ledges and tops stay flat. The layer's amount changes slowly along it: a ledge runs across blocks.
        const rockHere = rockiness[base];
        const side = Math.hypot(nX, nZ);
        if (rockHere > 0.05 && side > 0.2) {
          const layer = Math.floor((vy + (noise3(vx * 0.3, 0.5, vz * 0.3) - 0.5) * 0.35) / LAYER);
          const ledge = (noise3(vx * 0.28 + layer * 7.31, layer * 1.13, vz * 0.28 + layer * 3.17) - 0.5) * 2;
          const push = ledge * LAYER_DEPTH * Math.min(1, rockHere * 1.5) * side;
          vx += (nX / side) * push;
          vz += (nZ / side) * push;
        }
        verts.push(vx, vy, vz);
        vertNormals.push(nX, nY, nZ);
      }
    }
  }

  // 5. Quads across every sample edge where the surface crosses, owned by this chunk's samples only.
  const positions: number[] = [];
  const normals: number[] = [];
  const weights: number[] = [];
  const ownX0 = PAD, ownX1 = nx - PAD, ownZ0 = PAD, ownZ1 = nz - PAD;
  const halfWidth = width / 2, halfDepth = depth / 2;
  const weightCache = new Map<number, number[]>();
  const materialsAt = (v: number) => {
    let cached = weightCache.get(v);
    if (cached) return cached;
    const counts = [0, 0, 0, 0];
    let total = 0;
    const gx = verts[v * 3], gy = verts[v * 3 + 1], gz = verts[v * 3 + 2];
    for (let dz = -1; dz <= 0; dz += 1) {
      for (let dy = -1; dy <= 0; dy += 1) {
        for (let dx = -1; dx <= 0; dx += 1) {
          const block = blockAt(Math.floor(gx + 0.5 + dx), Math.floor(gy + 0.5 + dy), Math.floor(gz + 0.5 + dz));
          if (!isBodyBlock(block)) continue;
          counts[materialOfBlock(block)] += 1;
          total += 1;
        }
      }
    }
    if (total === 0) {
      counts[3] = 1;
      total = 1;
    }
    cached = counts.map((count) => Math.round((count / total) * 255));
    weightCache.set(v, cached);
    return cached;
  };
  const emit = (vertex: number) => {
    positions.push((verts[vertex * 3] - halfWidth) * blockSize, verts[vertex * 3 + 1] * blockSize, (verts[vertex * 3 + 2] - halfDepth) * blockSize);
    normals.push(Math.round(vertNormals[vertex * 3] * 127), Math.round(vertNormals[vertex * 3 + 1] * 127), Math.round(vertNormals[vertex * 3 + 2] * 127));
    const w = materialsAt(vertex);
    weights.push(w[0], w[1], w[2], w[3]);
  };
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) for (const v of [a, d, c, a, c, b]) emit(v);
    else for (const v of [a, b, c, a, c, d]) emit(v);
  };
  for (let k = 1; k < nz - 1; k += 1) {
    for (let j = 1; j < ny - 1; j += 1) {
      for (let i = 1; i < nx - 1; i += 1) {
        const here = density[index(i, j, k)] > 0.5;
        const owned = i >= ownX0 && i < ownX1 && k >= ownZ0 && k < ownZ1;
        if (!owned) continue;
        // +x edge: the four cells around it share (i, *, *).
        if (i + 1 < nx && here !== density[index(i + 1, j, k)] > 0.5) {
          quad(vertexOf[cellIndex(i, j - 1, k - 1)], vertexOf[cellIndex(i, j, k - 1)], vertexOf[cellIndex(i, j, k)], vertexOf[cellIndex(i, j - 1, k)], !here);
        }
        if (j + 1 < ny && here !== density[index(i, j + 1, k)] > 0.5) {
          quad(vertexOf[cellIndex(i - 1, j, k - 1)], vertexOf[cellIndex(i - 1, j, k)], vertexOf[cellIndex(i, j, k)], vertexOf[cellIndex(i, j, k - 1)], !here);
        }
        if (k + 1 < nz && here !== density[index(i, j, k + 1)] > 0.5) {
          quad(vertexOf[cellIndex(i - 1, j - 1, k)], vertexOf[cellIndex(i, j - 1, k)], vertexOf[cellIndex(i, j, k)], vertexOf[cellIndex(i - 1, j, k)], !here);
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
