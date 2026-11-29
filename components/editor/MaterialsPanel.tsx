"use client";

import { useState } from "react";
import type { MapTerrainMaterials } from "@/lib/maps/map-definition";
import {
  DEFAULT_CARDS,
  LIP_LIMITS,
  LIP_STYLES,
  patchTerrainMaterials,
  resolveTerrainMaterials,
  TERRAIN_MATERIALS,
  WALL_LIMITS,
  WALL_STYLES,
  type LipSettings,
  type TerrainMaterialId,
  type WallSettings,
} from "@/lib/terrain/terrain-materials";
import { Choice, Color, Toggle } from "./StylePanels";
import { Slider, type GroupHandler } from "./WindPanels";

/**
 * The Materials workspace: one card per terrain material, saying how it
 * looks once the map is baked (lib/terrain/terrain-materials.ts). The blocks
 * say what is where; the cards say what each material does as a wall and on
 * top of another material's wall. Game View (top bar) shows the result.
 */
export function MaterialsPanel({ materials, onChange, onGroup }: { materials: MapTerrainMaterials | undefined; onChange: (next: MapTerrainMaterials) => void; onGroup: GroupHandler }) {
  const [selected, setSelected] = useState<TerrainMaterialId>("stone");
  const resolved = resolveTerrainMaterials(materials);
  const card = resolved.card(selected);
  const label = TERRAIN_MATERIALS.find((material) => material.id === selected)?.label ?? selected;
  const setWall = (patch: Partial<WallSettings>) => onChange(patchTerrainMaterials(materials, selected, { wall: patch }));
  const setLip = (patch: Partial<LipSettings>) => onChange(patchTerrainMaterials(materials, selected, { lip: patch }));
  const changed = (id: TerrainMaterialId) => Boolean(materials?.cards?.[id]);

  const wallSlider = (key: keyof typeof WALL_LIMITS, text: string, step: number, digits = 2) => (
    <Slider label={text} value={card.wall[key]} min={WALL_LIMITS[key][0]} max={WALL_LIMITS[key][1]} step={step} digits={digits} onGroup={onGroup} groupLabel={`${label}: ${text}`} onChange={(value) => setWall({ [key]: value })} />
  );
  const lipSlider = (key: keyof typeof LIP_LIMITS, text: string, step: number) => (
    <Slider label={text} value={card.lip[key]} min={LIP_LIMITS[key][0]} max={LIP_LIMITS[key][1]} step={step} onGroup={onGroup} groupLabel={`${label}: ${text}`} onChange={(value) => setLip({ [key]: value })} />
  );

  return (
    <section className="editor-panel" aria-label="Materials">
      <header><strong>Materials</strong></header>
      <Toggle label="Generate terrain when baking" checked={resolved.enabled} onChange={(enabled) => onChange({ ...materials, enabled })} />
      <p className="editor-muted">Off: the map bakes as plain blocks. On: every material follows its card. Game View shows the result.</p>

      <div className="editor-material-list" role="listbox" aria-label="Terrain materials">
        {TERRAIN_MATERIALS.map((material) => {
          const materialCard = resolved.card(material.id);
          return (
            <button key={material.id} type="button" role="option" aria-selected={selected === material.id} className={selected === material.id ? "active" : ""} onClick={() => setSelected(material.id)}>
              <span>{material.label}{changed(material.id) ? " *" : ""}</span>
              <small>wall: {materialCard.wall.style} · lip: {materialCard.lip.style}</small>
            </button>
          );
        })}
      </div>

      <details open className="editor-inspector-section" aria-label={`${label} wall`}>
        <summary>{label}: wall</summary>
        <p className="editor-muted">What its exposed side becomes.</p>
        <Choice label="Wall style" value={card.wall.style} options={WALL_STYLES.map((style) => [style, style === "block" ? "Plain block" : "Rock"])} onChange={(style) => setWall({ style })} />
        {card.wall.style === "rock" ? (
          <>
            {wallSlider("stoneSize", "Stone length", 0.05)}
            {wallSlider("courseHeight", "Course height", 0.05)}
            {wallSlider("depth", "Depth (in and out)", 0.01)}
            {wallSlider("gap", "Gap", 0.005, 3)}
            {wallSlider("bevel", "Bevel", 0.01)}
            {wallSlider("roughness", "Roughness", 0.01)}
            {wallSlider("topOverhang", "Top overhang", 0.01)}
            {wallSlider("minHeight", "Lowest wall (blocks)", 1, 0)}
            {wallSlider("seed", "Seed", 1, 0)}
            <Color label="Stone colour" value={card.wall.color} onChange={(color) => setWall({ color })} />
            <Toggle label="Moss on the ledges" checked={card.wall.moss} onChange={(moss) => setWall({ moss })} />
          </>
        ) : null}
      </details>

      <details open className="editor-inspector-section" aria-label={`${label} lip`}>
        <summary>{label}: lip</summary>
        <p className="editor-muted">What it does as one block on top of a rock wall.</p>
        <Choice label="Lip style" value={card.lip.style} options={LIP_STYLES.map((style) => [style, style === "none" ? "None" : style === "grass" ? "Grass" : "Soil"])} onChange={(style) => setLip({ style })} />
        {card.lip.style !== "none" ? (
          <>
            {lipSlider("reach", "Reach", 0.01)}
            {lipSlider("raggedness", "Raggedness", 0.01)}
            {lipSlider("soilBand", "Soil band", 0.01)}
            <Color label="Lip colour" value={card.lip.color} onChange={(color) => setLip({ color })} />
          </>
        ) : null}
      </details>

      <button type="button" disabled={!changed(selected)} onClick={() => onChange(patchTerrainMaterials(materials, selected, { wall: DEFAULT_CARDS[selected].wall, lip: DEFAULT_CARDS[selected].lip }))}>
        Reset {label} to defaults
      </button>
    </section>
  );
}
