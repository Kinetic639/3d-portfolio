import { BLOCK_IDS } from "@/lib/world/block-registry";
import { SHAPE_IDS } from "@/lib/voxel-shapes/shape-ids";

/**
 * The cliff generator (docs/roadmap.md, W2/W3): turns the walls of a map's
 * blocks into rock, at bake time. The shape is the map's: nothing is
 * smoothed or moved. Where a rock block has an exposed side (a wall, a
 * step, a cliff), its flat face is replaced by stones laid in courses along
 * the whole wall, each a small bevelled block that sticks out or sits back
 * a little, so the wall reads as rock with ledges and crevices instead of a
 * stack of cubes. Stones run across block edges, so the grid does not show.
 *
 * Everything comes from code and the map's settings (`MapCliffs`): no model
 * files. The layout is a pure function of the blocks, the settings and the
 * seed, so a bake is repeatable.
 *
 * No three.js here: the bake (Node), the editor's bake worker and the tests
 * all run it. The result is flat-shaded triangles in world space.
 */

/** The map's cliff settings (map.json `environment.cliffs`); omitted fields take the defaults. */
export type MapCliffs = {
  /** Build rock on the map's walls when it is baked. Default off. */
  enabled?: boolean;
  /** Average length of a stone along the wall, in blocks. */
  stoneSize?: number;
  /** Average height of a course (a row of stones), in blocks. */
  courseHeight?: number;
  /** How far stones stick out of and sit back into the wall, in blocks: the depth of the crevices. */
  depth?: number;
  /** Gap between stones, in blocks. */
  gap?: number;
  /** Bevel of a stone's front edges, in blocks. */
  bevel?: number;
  /** How much a stone's front face tilts, in blocks: flat slabs at 0, rough rock above. */
  roughness?: number;
  /** How far the stones along the top edge of a cliff hang over it, in blocks; 0: none. */
  capOverhang?: number;
  /** Walls lower than this many blocks stay flat block faces. */
  minHeight?: number;
  /** Where Ground or Dirt tops a rock wall: how far the grass hangs over the rock, in blocks. */
  grassLip?: number;
  /** How ragged the grass's edge is, 0-1: an even edge at 0, tufts of very different reach at 1. */
  lipRaggedness?: number;
  /** A strip of soil under the grass, in blocks; 0: the rock starts right under the grass. */
  soilBand?: number;
  /** Rock colour (moss is added on Mossy Stone). */
  rockColor?: string;
  /** Changes the layout of the stones without changing anything else. */
  seed?: number;
};

export type CliffSettings = Required<MapCliffs>;

export const DEFAULT_CLIFFS: CliffSettings = {
  enabled: false,
  stoneSize: 1.1,
  courseHeight: 0.55,
  depth: 0.22,
  gap: 0.04,
  bevel: 0.07,
  roughness: 0.06,
  capOverhang: 0.15,
  minHeight: 1,
  grassLip: 0.2,
  lipRaggedness: 0.5,
  soilBand: 0.1,
  rockColor: "#8c877d",
  seed: 1,
};

/** Editor ranges for each number (the map validation uses them too). */
export const CLIFF_LIMITS: Record<Exclude<keyof MapCliffs, "enabled" | "rockColor">, [number, number]> = {
  stoneSize: [0.3, 4],
  courseHeight: [0.15, 2],
  depth: [0, 0.6],
  gap: [0, 0.2],
  bevel: [0, 0.3],
  roughness: [0, 0.3],
  capOverhang: [0, 0.6],
  minHeight: [1, 16],
  grassLip: [0, 0.6],
  lipRaggedness: [0, 1],
  soilBand: [0, 0.6],
  seed: [0, 9999],
};

export const resolveCliffs = (cliffs: MapCliffs | undefined): CliffSettings => ({ ...DEFAULT_CLIFFS, ...cliffs });

/** Blocks whose walls become rock. */
export const ROCK_BLOCKS: ReadonlySet<number> = new Set([BLOCK_IDS.Stone, BLOCK_IDS.MossyStone]);

/** Blocks that top a rock wall as soil: their side becomes rock, a strip of soil and a lip of grass (Ground) or soil (Dirt). */
export const SOIL_BLOCKS: ReadonlySet<number> = new Set([BLOCK_IDS.Ground, BLOCK_IDS.Dirt, BLOCK_IDS.ZoneGround]);

/** What the generator reads: the map's blocks. A VoxelWorld is one. */
export type CliffBlockSource = {
  config: { width: number; depth: number; minY: number; height: number; blockSize: number };
  getBlock: (x: number, y: number, z: number) => number;
  getShape: (x: number, y: number, z: number) => number;
};

export type WallDirection = "px" | "nx" | "pz" | "nz";

export type CliffMesh = {
  /** Triangles in world space, three vertices each. */
  positions: Float32Array;
  /** Per vertex, flat per triangle, scaled to -127..127. */
  normals: Int8Array;
  /** Per vertex, linear RGB scaled to 0..255. */
  colors: Uint8Array;
  triangles: number;
  /** Block faces the rock replaces: `wallKey(x, y, z, direction)`. The bake leaves them out. */
  replaced: Set<string>;
  stones: number;
};

export const wallKey = (x: number, y: number, z: number, direction: WallDirection) => `${x},${y},${z},${direction}`;

const DIRECTIONS: Array<{ id: WallDirection; dx: number; dz: number }> = [
  { id: "px", dx: 1, dz: 0 },
  { id: "nx", dx: -1, dz: 0 },
  { id: "pz", dx: 0, dz: 1 },
  { id: "nz", dx: 0, dz: -1 },
];

const isFullSolid = (source: CliffBlockSource, x: number, y: number, z: number) => {
  const { width, depth, minY, height } = source.config;
  if (x < 0 || z < 0 || x >= width || z >= depth || y < minY || y >= minY + height) return false;
  return source.getBlock(x, y, z) !== BLOCK_IDS.Air && source.getShape(x, y, z) === SHAPE_IDS.CUBE;
};

/** Something a wall faces: the edge of the map is not open air, so the foundations along it are no wall. */
const isOpen = (source: CliffBlockSource, x: number, y: number, z: number) => {
  const { width, depth } = source.config;
  if (x < 0 || z < 0 || x >= width || z >= depth) return false;
  return !isFullSolid(source, x, y, z);
};

const isRock = (source: CliffBlockSource, x: number, y: number, z: number) => isFullSolid(source, x, y, z) && ROCK_BLOCKS.has(source.getBlock(x, y, z));

/** A repeatable random number in [0, 1) from integers. */
function hash(...values: number[]) {
  let h = 0x811c9dc5;
  for (const value of values) {
    h ^= Math.floor(value * 1000) | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}

function srgbToLinear(value: number) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function parseColor(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [srgbToLinear(((value >> 16) & 255) / 255), srgbToLinear(((value >> 8) & 255) / 255), srgbToLinear((value & 255) / 255)];
}

const MOSS: [number, number, number] = [srgbToLinear(0.36), srgbToLinear(0.47), srgbToLinear(0.2)];
/** Averages of the grass-top and dirt textures, so the lip matches the ground it hangs from. */
const GRASS = parseColor("#588520");
const SOIL = parseColor("#754a28");

/** One wall plane: every exposed rock face that looks the same way from the same block boundary. */
type Plane = {
  direction: (typeof DIRECTIONS)[number];
  /** The boundary's coordinate across the wall (x for x-facing walls, z for z-facing), in grid units. */
  across: number;
  /** Per column along the wall (grid x or z): runs of exposed rock rows [bottom, top) and whether each is mossy. */
  columns: Map<number, Array<{ bottom: number; top: number; mossy: boolean; capped: boolean; soilTop: number | null; grass: boolean }>>;
};

class MeshWriter {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];

  triangle(a: number[], b: number[], c: number[], color: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-9) return;
    nx /= length;
    ny /= length;
    nz /= length;
    for (const point of [a, b, c]) {
      this.positions.push(point[0], point[1], point[2]);
      this.normals.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127));
      this.colors.push(color[0], color[1], color[2]);
    }
  }

  /** A quad that faces `facing`, whatever order its corners come in. */
  quadFacing(a: number[], b: number[], c: number[], d: number[], color: number[], facing: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const dot = (uy * vz - uz * vy) * facing[0] + (uz * vx - ux * vz) * facing[1] + (ux * vy - uy * vx) * facing[2];
    if (dot >= 0) this.quad(a, b, c, d, color);
    else this.quad(d, c, b, a, color);
  }

  /** a, b, c, d counter-clockwise seen from the front. */
  quad(a: number[], b: number[], c: number[], d: number[], color: number[]) {
    this.triangle(a, b, c, color);
    this.triangle(a, c, d, color);
  }
}

/**
 * Builds the rock for every rock wall of the map (or of `region`, in grid
 * columns, for a partial rebuild).
 */
export function buildCliffs(source: CliffBlockSource, settings: CliffSettings, region?: { minX: number; maxX: number; minZ: number; maxZ: number }): CliffMesh {
  const { width, depth, minY, height, blockSize } = source.config;
  const minX = region?.minX ?? 0, maxX = region?.maxX ?? width - 1;
  const minZ = region?.minZ ?? 0, maxZ = region?.maxZ ?? depth - 1;
  const replaced = new Set<string>();
  const planes = new Map<string, Plane>();

  // 1. Find the walls: exposed sides of rock blocks, in vertical runs at least minHeight tall.
  for (const direction of DIRECTIONS) {
    for (let z = minZ; z <= maxZ; z += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        let runStart: number | null = null;
        let mossy = false;
        for (let y = minY; y <= minY + height; y += 1) {
          const exposed = y < minY + height && isRock(source, x, y, z) && isOpen(source, x + direction.dx, y, z + direction.dz);
          if (exposed) {
            if (runStart === null) {
              runStart = y;
              mossy = false;
            }
            if (source.getBlock(x, y, z) === BLOCK_IDS.MossyStone) mossy = true;
            continue;
          }
          if (runStart === null) continue;
          const top = y;
          if (top - runStart >= settings.minHeight) {
            const across = direction.dx !== 0 ? x + (direction.dx > 0 ? 1 : 0) : z + (direction.dz > 0 ? 1 : 0);
            const along = direction.dx !== 0 ? z : x;
            const key = `${direction.id}:${across}`;
            let plane = planes.get(key);
            if (!plane) {
              plane = { direction, across, columns: new Map() };
              planes.set(key, plane);
            }
            // A cap where nothing stands on top of the wall.
            const capped = !isFullSolid(source, x, top, z);
            // One block of soil on top, open above and in front: it becomes part of the cliff, under a lip of grass.
            const soil = !capped && SOIL_BLOCKS.has(source.getBlock(x, top, z)) && source.getShape(x, top, z) === SHAPE_IDS.CUBE
              && isOpen(source, x + direction.dx, top, z + direction.dz) && !isFullSolid(source, x, top + 1, z);
            const runs = plane.columns.get(along) ?? [];
            runs.push({
              bottom: runStart,
              top: soil ? top + 1 - Math.min(0.9, settings.soilBand + settings.grassLip * 0.4) : top,
              mossy, capped,
              soilTop: soil ? top + 1 : null,
              grass: soil && source.getBlock(x, top, z) !== BLOCK_IDS.Dirt,
            });
            plane.columns.set(along, runs);
            for (let row = runStart; row < top; row += 1) replaced.add(wallKey(x, row, z, direction.id));
            if (soil) replaced.add(wallKey(x, top, z, direction.id));
          }
          runStart = null;
        }
      }
    }
  }

  // 2. Lay stones on each plane.
  const writer = new MeshWriter();
  const rock = parseColor(settings.rockColor);
  let stones = 0;
  const halfWidth = width / 2;
  const halfDepth = depth / 2;

  for (const plane of planes.values()) {
    const { direction, across } = plane;
    const seed = settings.seed + (direction.dx !== 0 ? 17 : 31) * across + (direction.dx + 2 * direction.dz) * 7;
    // Local frame: a along the wall (grid units), y up, n out of the wall. World point from (a, y, n).
    const normalX = direction.dx, normalZ = direction.dz;
    const point = (a: number, y: number, n: number): number[] => {
      if (normalX !== 0) return [(across - halfWidth + n * normalX) * blockSize, y * blockSize, (a - halfDepth) * blockSize];
      return [(a - halfWidth) * blockSize, y * blockSize, (across - halfDepth + n * normalZ) * blockSize];
    };
    // Which way "along" runs, seen from in front of the wall: counter-clockwise faces need a left-to-right a.
    const flip = (normalX > 0 || normalZ < 0) ? -1 : 1;
    const along = [...plane.columns.keys()].sort((left, right) => left - right);
    const columnsAt = (a: number) => plane.columns.get(a) ?? [];
    let bottom = Infinity, top = -Infinity;
    for (const runs of plane.columns.values()) {
      for (const run of runs) {
        bottom = Math.min(bottom, run.bottom);
        top = Math.max(top, run.top);
      }
    }
    // Is the block next to the wall's end solid (an inner corner, or the wall carries on), at this row?
    const solidBeside = (a: number, y: number) => {
      const row = Math.floor(y);
      if (normalX !== 0) {
        const x = across - (normalX > 0 ? 1 : 0);
        return isFullSolid(source, x + normalX, row, a) || !isFullSolid(source, x, row, a);
      }
      const z = across - (normalZ > 0 ? 1 : 0);
      return isFullSolid(source, a, row, z + normalZ) || !isFullSolid(source, a, row, z);
    };

    // Courses from the bottom of the lowest run to the top of the highest.
    let courseBottom = bottom;
    let course = 0;
    while (courseBottom < top - 1e-6) {
      const courseHeight = settings.courseHeight * (0.7 + 0.6 * hash(seed, course, 1));
      let courseTop = Math.min(top, courseBottom + courseHeight);
      if (top - courseTop < settings.courseHeight * 0.35) courseTop = top;
      // Stones along the course, staggered from the course below.
      let stoneStart = along[0] - hash(seed, course, 2) * settings.stoneSize;
      let index = 0;
      const end = along[along.length - 1] + 1;
      while (stoneStart < end) {
        const length = settings.stoneSize * (0.6 + 0.8 * hash(seed, course, index, 3));
        const stoneEnd = stoneStart + length;
        // Cut the stone to the wall: per block column, the part of the course the column's runs cover.
        const pieces: Array<{ a0: number; a1: number; y0: number; y1: number; mossy: boolean; capped: boolean }> = [];
        for (let a = Math.floor(stoneStart); a < Math.ceil(stoneEnd); a += 1) {
          const a0 = Math.max(stoneStart, a), a1 = Math.min(stoneEnd, a + 1);
          if (a1 - a0 < 1e-6) continue;
          for (const run of columnsAt(a)) {
            const y0 = Math.max(courseBottom, run.bottom), y1 = Math.min(courseTop, run.top);
            if (y1 - y0 < 0.1) continue;
            const capped = run.capped && Math.abs(y1 - run.top) < 1e-6;
            const last = pieces[pieces.length - 1];
            if (last && Math.abs(last.a1 - a0) < 1e-6 && Math.abs(last.y0 - y0) < 1e-6 && Math.abs(last.y1 - y1) < 1e-6) {
              last.a1 = a1;
              last.mossy ||= run.mossy;
              last.capped &&= capped;
            } else {
              pieces.push({ a0, a1, y0, y1, mossy: run.mossy, capped });
            }
          }
        }
        for (const piece of pieces) {
          if (piece.a1 - piece.a0 < 0.08) continue;
          const random = (salt: number) => hash(seed, course, index, piece.a0, salt);
          const out = (random(4) * 2 - 1) * settings.depth;
          // Free ends (an outer corner, the end of a wall) wrap round, so the corner is rock too.
          let a0 = piece.a0, a1 = piece.a1;
          const wrap = Math.max(0, out) + settings.gap;
          if (Number.isInteger(a0) && !columnsAt(a0 - 1).some((run) => run.bottom < piece.y1 && run.top > piece.y0) && !solidBeside(a0 - 1, (piece.y0 + piece.y1) / 2)) a0 -= wrap;
          if (Number.isInteger(a1) && !columnsAt(a1).some((run) => run.bottom < piece.y1 && run.top > piece.y0) && !solidBeside(a1, (piece.y0 + piece.y1) / 2)) a1 += wrap;
          const capOut = piece.capped ? settings.capOverhang : 0;
          const shade = 0.82 + 0.3 * random(5);
          const base = [0, 1, 2].map((channel) => rock[channel] * shade * (0.96 + 0.08 * random(6 + channel)));
          const color = base.map((value) => Math.round(Math.min(1, value) * 255));
          const moss = piece.mossy ? MOSS.map((value) => Math.round(value * (0.85 + 0.3 * random(9)) * 255)) : null;
          addStone(writer, point, flip, {
            a0: a0 + settings.gap / 2, a1: a1 - settings.gap / 2,
            y0: piece.y0 + settings.gap / 2, y1: piece.y1 - (piece.capped ? 0 : settings.gap / 2),
            front: out + capOut, back: -0.45,
            bevel: Math.min(settings.bevel, (piece.a1 - piece.a0) * 0.3, (piece.y1 - piece.y0) * 0.3),
            tilt: [0, 1, 2, 3].map((corner) => (random(10 + corner) * 2 - 1) * settings.roughness),
            color, moss,
          });
          stones += 1;
        }
        stoneStart = stoneEnd;
        index += 1;
      }
      courseBottom = courseTop;
      course += 1;
    }

    // The wall behind the stones, dark, so the gaps read as crevices and never show through; with a
    // floor and a ceiling, because the ground's and the wall's own faces stop at the old block face.
    const dark = rock.map((value) => Math.round(value * 0.32 * 255));
    const outward = [normalX, 0, normalZ];
    const back = -Math.max(0.05, settings.depth * 0.9);
    for (const a of along) {
      for (const run of columnsAt(a)) {
        writer.quadFacing(point(a, run.bottom, back), point(a + 1, run.bottom, back), point(a + 1, run.top, back), point(a, run.top, back), dark, outward);
        writer.quadFacing(point(a, run.bottom, back), point(a + 1, run.bottom, back), point(a + 1, run.bottom, 0.02), point(a, run.bottom, 0.02), dark, [0, 1, 0]);
        if (!run.capped && run.soilTop === null) writer.quadFacing(point(a, run.top, back), point(a + 1, run.top, back), point(a + 1, run.top, 0.02), point(a, run.top, 0.02), dark, [0, -1, 0]);
      }
    }

    // Soil on top: a strip of soil from the rock up to the grass, and the lip, tuft by tuft along the edge.
    const soilColor = SOIL.map((value) => Math.round(value * 0.75 * 255));
    for (const a of along) {
      for (const run of columnsAt(a)) {
        if (run.soilTop === null) continue;
        const soilTop = run.soilTop;
        writer.quadFacing(point(a, run.top, -0.03), point(a + 1, run.top, -0.03), point(a + 1, soilTop, -0.03), point(a, soilTop, -0.03), soilColor, outward);
        writer.quadFacing(point(a, run.top, back), point(a + 1, run.top, back), point(a + 1, run.top, -0.03), point(a, run.top, -0.03), soilColor, [0, 1, 0]);
        if (settings.grassLip <= 0) continue;
        // Does the lip carry on round the column's ends (a free end or an outer corner), or stop (the wall carries on)?
        const freeBefore = !columnsAt(a - 1).some((other) => other.soilTop === soilTop) && !solidBeside(a - 1, soilTop - 0.5);
        const freeAfter = !columnsAt(a + 1).some((other) => other.soilTop === soilTop) && !solidBeside(a + 1, soilTop - 0.5);
        let start = a - (freeBefore ? settings.grassLip : 0);
        const end = a + 1 + (freeAfter ? settings.grassLip : 0);
        let tuft = 0;
        while (start < end - 1e-6) {
          const random = (salt: number) => hash(seed, a, soilTop, tuft, salt);
          const width = Math.min(end - start, 0.22 + 0.25 * random(1));
          const reach = settings.grassLip * (1 - settings.lipRaggedness * 0.7 * random(2));
          const hang = 0.06 + (0.08 + settings.lipRaggedness * 0.16) * random(3);
          const blade = run.grass ? GRASS : SOIL;
          const shade = 0.88 + 0.22 * random(4);
          const color = blade.map((value) => Math.round(Math.min(1, value * shade) * 255));
          addStone(writer, point, flip, {
            // A touch above the ground's own top face, so the two never fight over the same pixels.
            a0: start, a1: start + width, y0: soilTop - hang, y1: soilTop + 0.012,
            front: reach, back: -0.1,
            bevel: Math.min(0.05, width * 0.3, hang * 0.4),
            tilt: [0, 1, 2, 3].map((corner) => (random(5 + corner) * 2 - 1) * 0.03),
            color, moss: color,
          });
          start += width;
          tuft += 1;
        }
      }
    }
  }

  return {
    positions: new Float32Array(writer.positions),
    normals: new Int8Array(writer.normals),
    colors: new Uint8Array(writer.colors),
    triangles: writer.positions.length / 9,
    replaced,
    stones,
  };
}

type Stone = {
  a0: number; a1: number; y0: number; y1: number;
  /** Front face distance out of the wall (negative: sunk in), and the back. */
  front: number; back: number;
  bevel: number;
  /** Extra depth of the four front corners: a rough, faceted face. */
  tilt: number[];
  color: number[];
  /** Colour of the faces that look up, on Mossy Stone. */
  moss: number[] | null;
};

/** A bevelled stone: front face, four bevels, four sides. Corners listed left to right as seen from the front. */
function addStone(writer: MeshWriter, point: (a: number, y: number, n: number) => number[], flip: number, stone: Stone) {
  const { y0, y1, front, back, bevel, tilt, color, moss } = stone;
  // Left and right as seen from in front of the wall.
  const left = flip > 0 ? stone.a0 : stone.a1;
  const right = flip > 0 ? stone.a1 : stone.a0;
  const inward = flip > 0 ? 1 : -1;
  const inner = (a: number, side: number) => a + inward * side * bevel;
  // Front corners (bevelled in, tilted): bottom-left, bottom-right, top-right, top-left.
  const f = [
    point(inner(left, 1), y0 + bevel, front + tilt[0]),
    point(inner(right, -1), y0 + bevel, front + tilt[1]),
    point(inner(right, -1), y1 - bevel, front + tilt[2]),
    point(inner(left, 1), y1 - bevel, front + tilt[3]),
  ];
  const rim = front - bevel;
  // Outline at the foot of the bevel, and at the back.
  const o = [point(left, y0, rim), point(right, y0, rim), point(right, y1, rim), point(left, y1, rim)];
  const b = [point(left, y0, back), point(right, y0, back), point(right, y1, back), point(left, y1, back)];
  const up = moss ?? color;
  const lit = color.map((value) => Math.min(255, Math.round(value * 1.12)));
  writer.quad(f[0], f[1], f[2], f[3], color);
  writer.quad(o[0], o[1], f[1], f[0], color); // bottom bevel
  writer.quad(o[1], o[2], f[2], f[1], color); // right bevel
  writer.quad(f[3], f[2], o[2], o[3], moss ? up : lit); // top bevel
  writer.quad(o[3], o[0], f[0], f[3], color); // left bevel
  writer.quad(b[0], b[1], o[1], o[0], color); // bottom side
  writer.quad(o[1], b[1], b[2], o[2], color); // right side
  writer.quad(o[3], o[2], b[2], b[3], up); // top side
  writer.quad(b[0], o[0], o[3], b[3], color); // left side
}
