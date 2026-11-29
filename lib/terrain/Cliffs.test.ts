import { describe, expect, it } from "vitest";
import { BLOCK_IDS } from "@/lib/world/block-registry";
import { SHAPE_IDS } from "@/lib/voxel-shapes/shape-ids";
import { buildCliffs, wallKey, type CliffBlockSource } from "./cliffs";
import { patchTerrainMaterials, resolveTerrainMaterials, type LipSettings, type WallSettings } from "./terrain-materials";

/** A small world: ground at y 0, plus the listed blocks. */
function world(blocks: Array<[number, number, number, number]>): CliffBlockSource {
  const config = { width: 12, depth: 12, minY: 0, height: 8, blockSize: 1 };
  const cells = new Map(blocks.map(([x, y, z, block]) => [`${x},${y},${z}`, block]));
  return {
    config,
    getBlock: (x, y, z) => (y === 0 ? BLOCK_IDS.Ground : cells.get(`${x},${y},${z}`) ?? BLOCK_IDS.Air),
    getShape: () => SHAPE_IDS.CUBE,
  };
}

/** A stone wall along z at x = 4, two blocks high (y 1-2), z 3-7. */
const wall = () => {
  const blocks: Array<[number, number, number, number]> = [];
  for (let z = 3; z <= 7; z += 1) for (let y = 1; y <= 2; y += 1) blocks.push([4, y, z, BLOCK_IDS.Stone]);
  return blocks;
};

/** Cards with these changes to the stone wall and the ground lip. */
const cards = (wall: Partial<WallSettings> = {}, lip: Partial<LipSettings> = {}) =>
  resolveTerrainMaterials(patchTerrainMaterials(patchTerrainMaterials({ enabled: true }, "stone", { wall }), "ground", { lip }));
const settings = cards();
const lipReach = settings.card("ground").lip.reach;

describe("cliff generator", () => {
  it("replaces every exposed side of a rock wall, and nothing of the ground", () => {
    const mesh = buildCliffs(world(wall()), settings);
    expect(mesh.replaced.has(wallKey(4, 1, 3, "px"))).toBe(true);
    expect(mesh.replaced.has(wallKey(4, 2, 7, "nx"))).toBe(true);
    // The wall's ends.
    expect(mesh.replaced.has(wallKey(4, 1, 7, "pz"))).toBe(true);
    expect(mesh.replaced.has(wallKey(4, 2, 3, "nz"))).toBe(true);
    // Two long sides of 5 x 2, two ends of 1 x 2.
    expect(mesh.replaced.size).toBe(5 * 2 * 2 + 2 * 2);
    expect([...mesh.replaced].some((key) => key.split(",")[1] === "0")).toBe(false);
    expect(mesh.triangles).toBeGreaterThan(0);
  });

  it("faces the stones out of the wall", () => {
    const mesh = buildCliffs(world(wall()), settings);
    let outward = 0, inward = 0;
    for (let vertex = 0; vertex < mesh.positions.length / 3; vertex += 3) {
      const x = mesh.positions[vertex * 3];
      const nx = mesh.normals[vertex * 3] / 127;
      if (Math.abs(nx) < 0.9) continue;
      // The +x side of the wall is at x = 5 - 6 = -1 in world space, the -x side at -2.
      const out = (x > -1.3 && nx > 0) || (x < -1.7 && nx < 0);
      if (x > -1.3 || x < -1.7) {
        if (out) outward += 1;
        else inward += 1;
      }
    }
    expect(outward).toBeGreaterThan(inward * 4);
  });

  it("is repeatable, and the seed changes the layout", () => {
    const a = buildCliffs(world(wall()), settings);
    const b = buildCliffs(world(wall()), settings);
    const c = buildCliffs(world(wall()), cards({ seed: 2 }));
    expect(Array.from(b.positions)).toEqual(Array.from(a.positions));
    expect(Array.from(c.positions)).not.toEqual(Array.from(a.positions));
  });

  it("leaves walls lower than minHeight, and walls of other blocks, as they are", () => {
    expect(buildCliffs(world(wall()), cards({ minHeight: 3 })).replaced.size).toBe(0);
    const dirt = wall().map(([x, y, z]) => [x, y, z, BLOCK_IDS.Dirt] as [number, number, number, number]);
    expect(buildCliffs(world(dirt), settings).replaced.size).toBe(0);
  });

  it("keeps the rock within a fraction of a block of the wall", () => {
    const mesh = buildCliffs(world(wall()), cards({ depth: 0.3, topOverhang: 0.2, roughness: 0.1 }));
    let minX = Infinity, maxX = -Infinity;
    for (let index = 0; index < mesh.positions.length; index += 3) {
      minX = Math.min(minX, mesh.positions[index]);
      maxX = Math.max(maxX, mesh.positions[index]);
    }
    // Wall spans x -2..-1; rock may stand out by depth + overhang + roughness at most.
    expect(maxX).toBeLessThanOrEqual(-1 + 0.3 + 0.2 + 0.1 + 1e-6);
    expect(minX).toBeGreaterThanOrEqual(-2 - 0.3 - 0.2 - 0.1 - 1e-6);
  });
});

describe("cliff generator at the map's edge", () => {
  it("does not build rock on foundations along the edge of the map", () => {
    const blocks: Array<[number, number, number, number]> = [];
    for (let z = 0; z < 12; z += 1) for (let x = 0; x < 12; x += 1) blocks.push([x, 1, z, BLOCK_IDS.Stone]);
    expect(buildCliffs(world(blocks), settings).replaced.size).toBe(0);
  });
});

describe("cliff generator with soil on top", () => {
  /** The stone wall with one layer of Ground on top (y 3). */
  const capped = () => [...wall(), ...wall().filter(([, y]) => y === 2).map(([x, , z]) => [x, 3, z, BLOCK_IDS.Ground] as [number, number, number, number])];

  it("takes in the soil block's side, and hangs a lip of grass over the rock", () => {
    const bare = buildCliffs(world(wall()), settings);
    const mesh = buildCliffs(world(capped()), settings);
    expect(mesh.replaced.has(wallKey(4, 3, 5, "px"))).toBe(true);
    expect(mesh.replaced.size).toBe(bare.replaced.size + 5 * 2 + 2);
    // The lip reaches out beyond the wall at the top of the soil block (y 4), by about grassLip.
    let reach = -Infinity;
    for (let index = 0; index < mesh.positions.length; index += 3) {
      if (mesh.positions[index + 1] > 3.9) reach = Math.max(reach, mesh.positions[index]);
    }
    expect(reach).toBeGreaterThan(-1 + lipReach * 0.25);
    expect(reach).toBeLessThanOrEqual(-1 + lipReach + 0.05);
  });

  it("leaves soil that is not on rock, or two blocks deep, as it is", () => {
    const twoDeep = [...capped(), ...wall().filter(([, y]) => y === 2).map(([x, , z]) => [x, 4, z, BLOCK_IDS.Ground] as [number, number, number, number])];
    expect(buildCliffs(world(twoDeep), settings).replaced.has(wallKey(4, 3, 5, "px"))).toBe(false);
  });
});

describe("material cards drive the walls", () => {
  it("makes rock of any material whose card says rock, and none of stone whose card says block", () => {
    const sand = wall().map(([x, y, z]) => [x, y, z, BLOCK_IDS.Sand] as [number, number, number, number]);
    expect(buildCliffs(world(sand), settings).replaced.size).toBe(0);
    const sandRock = resolveTerrainMaterials(patchTerrainMaterials({ enabled: true }, "sand", { wall: { style: "rock" } }));
    expect(buildCliffs(world(sand), sandRock).replaced.size).toBe(5 * 2 * 2 + 2 * 2);
    expect(buildCliffs(world(wall()), cards({ style: "block" })).replaced.size).toBe(0);
  });

  it("gives a lip to any material whose card has one, and none to ground set to none", () => {
    const top = (block: number) => [...wall(), ...wall().filter(([, y]) => y === 2).map(([x, , z]) => [x, 3, z, block] as [number, number, number, number])];
    expect(buildCliffs(world(top(BLOCK_IDS.Ground)), cards({}, { style: "none" })).replaced.has(wallKey(4, 3, 5, "px"))).toBe(false);
    const sandLip = resolveTerrainMaterials(patchTerrainMaterials({ enabled: true }, "sand", { lip: { style: "soil" } }));
    expect(buildCliffs(world(top(BLOCK_IDS.Sand)), sandLip).replaced.has(wallKey(4, 3, 5, "px"))).toBe(true);
  });

  it("stores only what differs from the defaults", () => {
    const stored = patchTerrainMaterials(patchTerrainMaterials(undefined, "stone", { wall: { depth: 0.4 } }), "stone", { wall: { depth: resolveTerrainMaterials(undefined).card("stone").wall.depth } });
    expect(stored.cards?.stone).toBeUndefined();
  });
});
