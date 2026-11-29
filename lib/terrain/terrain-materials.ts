import { BLOCK_IDS } from "@/lib/world/block-registry";

/**
 * Terrain material cards (docs/terrain-engine.md): how each kind of block
 * looks once the map is baked. The blocks say what is where; a card says
 * what that material does as a wall, and as the edge on top of another
 * material's wall. The terrain generators read only the cards, so every
 * combination of materials follows the same rules, with no case written for
 * one block in code.
 *
 * Cards live in the map (map.json `terrainMaterials`): only what differs
 * from the defaults is stored.
 */

/** What a material's exposed side becomes. "block": its plain block face; "rock": stones in courses (lib/terrain/cliffs.ts). */
export type WallStyle = "block" | "rock";
/** What a material does on top of another material's rock wall. "none": nothing; "grass" / "soil": a ragged lip hanging over the edge. */
export type LipStyle = "none" | "grass" | "soil";

export type WallSettings = {
  style: WallStyle;
  /** Average length of a stone along the wall, in blocks. */
  stoneSize: number;
  /** Average height of a row of stones, in blocks. */
  courseHeight: number;
  /** How far stones stick out of and sit back into the wall, in blocks. */
  depth: number;
  /** Gap between stones, in blocks. */
  gap: number;
  /** Bevel of a stone's front edges, in blocks. */
  bevel: number;
  /** Tilt of a stone's front face, in blocks: flat at 0. */
  roughness: number;
  /** How far the stones along the top of a wall with nothing on it hang over the edge, in blocks. */
  topOverhang: number;
  /** Walls lower than this many blocks keep their block faces. */
  minHeight: number;
  /** Colour of the stones; each varies a little around it. */
  color: string;
  /** Moss on the ledges. */
  moss: boolean;
  /** Another layout of the same stones. */
  seed: number;
};

export type LipSettings = {
  style: LipStyle;
  /** How far the lip hangs over the rock, in blocks. */
  reach: number;
  /** How uneven its edge is, 0-1. */
  raggedness: number;
  /** A strip of soil between the rock and the lip, in blocks. */
  soilBand: number;
  color: string;
};

export type TerrainMaterialCard = { wall: WallSettings; lip: LipSettings };

/** The materials that have cards: every terrain block a map is built from. */
export const TERRAIN_MATERIALS = [
  { id: "ground", block: BLOCK_IDS.Ground, label: "Ground (grass)" },
  { id: "dirt", block: BLOCK_IDS.Dirt, label: "Dirt" },
  { id: "stone", block: BLOCK_IDS.Stone, label: "Stone" },
  { id: "mossyStone", block: BLOCK_IDS.MossyStone, label: "Mossy Stone" },
  { id: "sand", block: BLOCK_IDS.Sand, label: "Sand" },
  { id: "path", block: BLOCK_IDS.Path, label: "Path" },
  { id: "pathDirt", block: BLOCK_IDS.PathDirt, label: "Path Dirt" },
  { id: "riverbed", block: BLOCK_IDS.Riverbed, label: "Riverbed" },
  { id: "woodPlanks", block: BLOCK_IDS.WoodPlanks, label: "Wood Planks" },
  { id: "zoneGround", block: BLOCK_IDS.ZoneGround, label: "Zone Ground" },
] as const;

export type TerrainMaterialId = (typeof TERRAIN_MATERIALS)[number]["id"];

/** What the map stores: on/off, and per material only the settings that differ from the defaults. */
export type MapTerrainMaterials = {
  /** Build the generated terrain (rock, lips) when the map is baked. Off: plain blocks. */
  enabled?: boolean;
  cards?: Partial<Record<TerrainMaterialId, { wall?: Partial<WallSettings>; lip?: Partial<LipSettings> }>>;
};

const BLOCK_WALL: WallSettings = {
  style: "block",
  stoneSize: 1.1,
  courseHeight: 0.55,
  depth: 0.22,
  gap: 0.04,
  bevel: 0.07,
  roughness: 0.06,
  topOverhang: 0.15,
  minHeight: 1,
  color: "#8c877d",
  moss: false,
  seed: 1,
};

const NO_LIP: LipSettings = { style: "none", reach: 0.2, raggedness: 0.5, soilBand: 0.1, color: "#588520" };

/** Defaults, before a map changes anything: rock from stone, grass and soil lips from ground and dirt, plain blocks elsewhere. */
export const DEFAULT_CARDS: Record<TerrainMaterialId, TerrainMaterialCard> = {
  ground: { wall: BLOCK_WALL, lip: { ...NO_LIP, style: "grass" } },
  zoneGround: { wall: BLOCK_WALL, lip: { ...NO_LIP, style: "grass" } },
  dirt: { wall: BLOCK_WALL, lip: { ...NO_LIP, style: "soil", color: "#754a28" } },
  stone: { wall: { ...BLOCK_WALL, style: "rock" }, lip: NO_LIP },
  mossyStone: { wall: { ...BLOCK_WALL, style: "rock", moss: true }, lip: NO_LIP },
  sand: { wall: BLOCK_WALL, lip: NO_LIP },
  path: { wall: BLOCK_WALL, lip: NO_LIP },
  pathDirt: { wall: BLOCK_WALL, lip: NO_LIP },
  riverbed: { wall: BLOCK_WALL, lip: NO_LIP },
  woodPlanks: { wall: BLOCK_WALL, lip: NO_LIP },
};

/** Ranges of the numeric settings, for the editor and the map validation. */
export const WALL_LIMITS: Record<Exclude<keyof WallSettings, "style" | "color" | "moss">, [number, number]> = {
  stoneSize: [0.3, 4],
  courseHeight: [0.15, 2],
  depth: [0, 0.6],
  gap: [0, 0.2],
  bevel: [0, 0.3],
  roughness: [0, 0.3],
  topOverhang: [0, 0.6],
  minHeight: [1, 16],
  seed: [0, 9999],
};
export const LIP_LIMITS: Record<Exclude<keyof LipSettings, "style" | "color">, [number, number]> = {
  reach: [0, 0.6],
  raggedness: [0, 1],
  soilBand: [0, 0.6],
};

export const WALL_STYLES: WallStyle[] = ["block", "rock"];
export const LIP_STYLES: LipStyle[] = ["none", "grass", "soil"];

/** A map's cards, every setting filled in, looked up by block. */
export type ResolvedTerrainMaterials = {
  enabled: boolean;
  /** The card of a block, or null for blocks without one (technical blocks). */
  cardFor: (blockId: number) => TerrainMaterialCard | null;
  card: (id: TerrainMaterialId) => TerrainMaterialCard;
};

export function resolveTerrainMaterials(materials: MapTerrainMaterials | undefined): ResolvedTerrainMaterials {
  const cards = new Map<TerrainMaterialId, TerrainMaterialCard>();
  const byBlock = new Map<number, TerrainMaterialCard>();
  for (const material of TERRAIN_MATERIALS) {
    const stored = materials?.cards?.[material.id];
    const defaults = DEFAULT_CARDS[material.id];
    const card = { wall: { ...defaults.wall, ...stored?.wall }, lip: { ...defaults.lip, ...stored?.lip } };
    cards.set(material.id, card);
    byBlock.set(material.block, card);
  }
  return {
    enabled: materials?.enabled ?? false,
    cardFor: (blockId) => byBlock.get(blockId) ?? null,
    card: (id) => cards.get(id)!,
  };
}

/** The map's stored cards with one change: only values that differ from the defaults are kept. */
export function patchTerrainMaterials(materials: MapTerrainMaterials | undefined, id: TerrainMaterialId, patch: { wall?: Partial<WallSettings>; lip?: Partial<LipSettings> }): MapTerrainMaterials {
  const current = materials?.cards?.[id] ?? {};
  const defaults = DEFAULT_CARDS[id];
  const diff = <T extends object>(values: Partial<T>, base: T) => Object.fromEntries(Object.entries(values).filter(([key, value]) => base[key as keyof T] !== value)) as Partial<T>;
  const wall = diff({ ...current.wall, ...patch.wall }, defaults.wall);
  const lip = diff({ ...current.lip, ...patch.lip }, defaults.lip);
  const card = { ...(Object.keys(wall).length ? { wall } : {}), ...(Object.keys(lip).length ? { lip } : {}) };
  const cards = { ...materials?.cards };
  if (Object.keys(card).length) cards[id] = card;
  else delete cards[id];
  return { ...materials, cards };
}

const isColor = (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const inRange = (value: unknown, [min, max]: [number, number]) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

/** Validation messages for a stored `terrainMaterials`. */
export function validateTerrainMaterials(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value !== "object" || value === null) return ["terrainMaterials must be an object."];
  const errors: string[] = [];
  const materials = value as Record<string, unknown>;
  if (materials.enabled !== undefined && typeof materials.enabled !== "boolean") errors.push("terrainMaterials.enabled must be true or false.");
  const cards = materials.cards;
  if (cards === undefined) return errors;
  if (typeof cards !== "object" || cards === null) return [...errors, "terrainMaterials.cards must be an object."];
  const known = new Set<string>(TERRAIN_MATERIALS.map((material) => material.id));
  for (const [id, card] of Object.entries(cards as Record<string, unknown>)) {
    const path = `terrainMaterials.cards.${id}`;
    if (!known.has(id)) {
      errors.push(`${path} is not a terrain material.`);
      continue;
    }
    const { wall, lip } = (card ?? {}) as { wall?: Record<string, unknown>; lip?: Record<string, unknown> };
    for (const [key, field] of Object.entries(wall ?? {})) {
      const ok = key === "style" ? WALL_STYLES.includes(field as WallStyle)
        : key === "color" ? isColor(field)
          : key === "moss" ? typeof field === "boolean"
            : key in WALL_LIMITS && inRange(field, WALL_LIMITS[key as keyof typeof WALL_LIMITS]);
      if (!ok) errors.push(`${path}.wall.${key} is not valid.`);
    }
    for (const [key, field] of Object.entries(lip ?? {})) {
      const ok = key === "style" ? LIP_STYLES.includes(field as LipStyle)
        : key === "color" ? isColor(field)
          : key in LIP_LIMITS && inRange(field, LIP_LIMITS[key as keyof typeof LIP_LIMITS]);
      if (!ok) errors.push(`${path}.lip.${key} is not valid.`);
    }
  }
  return errors;
}

/**
 * Maps saved with the first cliff settings (environment.cliffs, one set for
 * all rock): the same look as cards.
 */
export function migrateCliffSettings(cliffs: Record<string, unknown> | undefined): MapTerrainMaterials | undefined {
  if (!cliffs) return undefined;
  const number = (key: string) => (typeof cliffs[key] === "number" ? (cliffs[key] as number) : undefined);
  const wall: Partial<WallSettings> = Object.fromEntries(Object.entries({
    stoneSize: number("stoneSize"), courseHeight: number("courseHeight"), depth: number("depth"), gap: number("gap"), bevel: number("bevel"),
    roughness: number("roughness"), topOverhang: number("capOverhang"), minHeight: number("minHeight"), seed: number("seed"),
    color: typeof cliffs.rockColor === "string" ? cliffs.rockColor : undefined,
  }).filter(([, value]) => value !== undefined));
  const lip: Partial<LipSettings> = Object.fromEntries(Object.entries({
    reach: number("grassLip"), raggedness: number("lipRaggedness"), soilBand: number("soilBand"),
  }).filter(([, value]) => value !== undefined));
  let materials: MapTerrainMaterials = { enabled: cliffs.enabled === true };
  for (const id of ["stone", "mossyStone"] as const) materials = patchTerrainMaterials(materials, id, { wall });
  for (const id of ["ground", "zoneGround", "dirt"] as const) materials = patchTerrainMaterials(materials, id, { lip });
  return materials;
}
