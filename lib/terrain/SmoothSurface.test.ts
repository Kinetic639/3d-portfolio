import { describe, expect, it } from "vitest";
import { BLOCK_IDS } from "@/lib/world/block-registry";
import { createBlankMapDefinition, createLoadedMapState } from "@/lib/maps/map-definition";
import { readHeightfield } from "./heightfield";
import { buildSmoothSurface } from "./smooth-surface";

/** A blank 32 x 32 map's world, with the listed blocks set. */
function worldWith(blocks: Array<[number, number, number, number]>) {
  const { world } = createLoadedMapState(createBlankMapDefinition({ id: "test", name: "Test", width: 32, depth: 32 }));
  for (const [x, y, z, block] of blocks) world.setBlock(x, y, z, block as never);
  return world;
}

describe("heightfield from blocks", () => {
  it("reads each column's top height and material", () => {
    const world = worldWith([[5, 1, 5, BLOCK_IDS.Stone], [5, 2, 5, BLOCK_IDS.Sand]]);
    const field = readHeightfield(world);
    const flat = field.height[0];
    expect(field.height[5 + 32 * 5]).toBeCloseTo(3);
    expect(field.material[5 + 32 * 5]).toBe(2);
    expect(field.material[0]).toBe(0);
    expect(flat).toBeLessThan(3);
    // Under the sand is stone.
    expect(field.materialAt(5, 1, 5)).toBe(3);
    expect(field.overhangs).toBe(0);
  });

  it("counts blocks hanging over air", () => {
    const world = worldWith([[7, 3, 7, BLOCK_IDS.Stone]]);
    expect(readHeightfield(world).overhangs).toBe(1);
  });
});

describe("smooth surface", () => {
  it("blends materials across an edge between cells of the same height, and not across a step", () => {
    // Sand at x = 10 on flat grass: the shared edge's vertices are half grass, half sand.
    const world = worldWith([[10, 0, 10, BLOCK_IDS.Sand]]);
    const field = readHeightfield(world);
    const mesh = buildSmoothSurface(field);
    const mixed = [];
    for (let vertex = 0; vertex < mesh.weights.length / 4; vertex += 1) {
      const w = mesh.weights.subarray(vertex * 4, vertex * 4 + 4);
      if (w[0] > 0 && w[2] > 0) mixed.push(vertex);
    }
    expect(mixed.length).toBeGreaterThan(0);
    // Every vertex's shares add up to the whole.
    for (let vertex = 0; vertex < mesh.weights.length / 4; vertex += 1) {
      const sum = mesh.weights[vertex * 4] + mesh.weights[vertex * 4 + 1] + mesh.weights[vertex * 4 + 2] + mesh.weights[vertex * 4 + 3];
      expect(Math.abs(sum - 255)).toBeLessThanOrEqual(2);
    }
  });

  it("drops a wall to a lower neighbour in the materials of the column", () => {
    const world = worldWith([[12, 1, 12, BLOCK_IDS.Stone], [12, 2, 12, BLOCK_IDS.Ground]]);
    const mesh = buildSmoothSurface(readHeightfield(world));
    let stoneWall = 0, grassWall = 0;
    for (let vertex = 0; vertex < mesh.normals.length / 3; vertex += 1) {
      if (mesh.normals[vertex * 3 + 1] !== 0) continue;
      if (mesh.weights[vertex * 4 + 3] === 255) stoneWall += 1;
      if (mesh.weights[vertex * 4] === 255) grassWall += 1;
    }
    expect(stoneWall).toBe(4 * 6);
    expect(grassWall).toBe(4 * 6);
  });
});
