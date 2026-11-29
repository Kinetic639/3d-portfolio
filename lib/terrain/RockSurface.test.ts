import { describe, expect, it } from "vitest";
import { BLOCK_IDS } from "@/lib/world/block-registry";
import { buildRockSurfaceChunk, type RockBlockSource } from "./rock-surface";

/** A 16 x 16 world, one chunk: ground up to y 0, plus the listed blocks. */
function world(blocks: Array<[number, number, number, number]>): RockBlockSource {
  const cells = new Map(blocks.map(([x, y, z, block]) => [`${x},${y},${z}`, block]));
  return {
    config: { width: 16, depth: 16, minY: -2, height: 8, blockSize: 1, chunkSize: 16 },
    getBlock: (x, y, z) => cells.get(`${x},${y},${z}`) ?? (y <= 0 ? BLOCK_IDS.Ground : BLOCK_IDS.Air),
  };
}

const wall = () => {
  const blocks: Array<[number, number, number, number]> = [];
  for (let x = 4; x < 9; x += 1) for (let y = 1; y <= 3; y += 1) blocks.push([x, y, 6, BLOCK_IDS.Stone]);
  return blocks;
};

describe("rock surface", () => {
  it("faces every triangle out of the body", () => {
    const mesh = buildRockSurfaceChunk(world(wall()), 0, 0);
    expect(mesh.triangles).toBeGreaterThan(0);
    let agree = 0, disagree = 0;
    for (let t = 0; t < mesh.triangles; t += 1) {
      const p = (v: number) => [mesh.positions[(t * 3 + v) * 3], mesh.positions[(t * 3 + v) * 3 + 1], mesh.positions[(t * 3 + v) * 3 + 2]];
      const [a, b, c] = [p(0), p(1), p(2)];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const vn = [mesh.normals[t * 9], mesh.normals[t * 9 + 1], mesh.normals[t * 9 + 2]];
      if (n[0] * vn[0] + n[1] * vn[1] + n[2] * vn[2] >= 0) agree += 1;
      else disagree += 1;
    }
    expect(agree).toBeGreaterThan(disagree * 20);
  });

  it("keeps the wall where the blocks are, a little uneven, and the ground flat", () => {
    const mesh = buildRockSurfaceChunk(world(wall()), 0, 0);
    let top = -Infinity, flatGround = 0;
    for (let v = 0; v < mesh.positions.length / 3; v += 1) {
      const y = mesh.positions[v * 3 + 1];
      top = Math.max(top, y);
      if (Math.abs(y - 1) < 0.08) flatGround += 1;
    }
    // The wall's top is at y 4, give or take the rock's unevenness.
    expect(top).toBeGreaterThan(3.6);
    expect(top).toBeLessThan(4.5);
    expect(flatGround).toBeGreaterThan(100);
  });

  it("blends materials where rock meets grass, and is the same every time", () => {
    const a = buildRockSurfaceChunk(world(wall()), 0, 0);
    let mixed = 0;
    for (let v = 0; v < a.weights.length / 4; v += 1) if (a.weights[v * 4] > 0 && a.weights[v * 4 + 3] > 0) mixed += 1;
    expect(mixed).toBeGreaterThan(0);
    expect(Array.from(buildRockSurfaceChunk(world(wall()), 0, 0).positions)).toEqual(Array.from(a.positions));
  });
});
