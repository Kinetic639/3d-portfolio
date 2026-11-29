# Terrain engine

How the world's terrain gets its look. The rule: **the blocks say what is where; the material cards say how it looks.** Nothing in code is written for one block.

## The parts

1. **Blocks** (Terrain workspace, or a procedural generator later): shape and material of every cell. This is the only thing that says where things are.
2. **Material cards** (Materials workspace, `lib/terrain/terrain-materials.ts`): one card per terrain material (Ground, Dirt, Stone, Mossy Stone, Sand, Path, Path Dirt, Riverbed, Wood Planks, Zone Ground). Stored in the map (`terrainMaterials` in map.json), only what differs from the defaults.
3. **Generators** (run when the map is baked): they look at the blocks and their neighbours, and build what each card asks for.
4. **Result**: the same bake in the game, in Game View and in the editor's Show Baked.

## What a card holds today

| Part | Says | Settings |
|---|---|---|
| Wall | What the material's exposed side becomes: a plain block face, or rock (stones in courses) | style, stone length, course height, depth, gap, bevel, roughness, top overhang, lowest wall, seed, colour, moss |
| Lip | What one block of it does on top of a rock wall: nothing, or a ragged lip of grass or soil hanging over the edge | style, reach, raggedness, soil band, colour |

Defaults: Stone and Mossy Stone walls are rock; Ground and Zone Ground have a grass lip, Dirt a soil lip; everything else stays a plain block. Any material can be given any style.

**Generate terrain when baking** (top of the Materials workspace) turns the whole thing on for a map. Off: the map bakes as plain blocks.

## Generators

| Generator | Reads | Code | State |
|---|---|---|---|
| Walls and lips | wall and lip of each card | `lib/terrain/cliffs.ts` | done |
| Surfaces: continuous textures, blending at material borders | surface part of a card (to add) | — | next |
| Decorations along borders and edges (tufts, pebbles) | decoration part of a card (to add) | — | later |
| Live view while editing | all | — | later |

New behaviour goes into a card and its generator, never into a case for one block.

## Working with it

1. Build the shape with blocks (Terrain).
2. Materials → tick **Generate terrain when baking**, pick a material, set its card.
3. **Game View** (top bar) bakes and shows the result. **Restore Editor** goes back.

Maps saved with the first cliff settings (`environment.cliffs`) are read as cards with the same values.
