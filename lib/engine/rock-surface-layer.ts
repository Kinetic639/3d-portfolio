import * as THREE from "three";
import { buildRockSurfaceChunk, type RockBlockSource } from "@/lib/terrain/rock-surface";
import { createSmoothTerrainMaterial, createSurfaceGeometry } from "./smooth-terrain";

/**
 * The terrain body in the editor, live: one mesh per chunk, rebuilt as
 * blocks change (lib/terrain/rock-surface.ts).
 */
export class RockSurfaceLayer {
  readonly group = new THREE.Group();
  private readonly material = createSmoothTerrainMaterial();
  private readonly meshes = new Map<string, THREE.Mesh>();

  constructor(private readonly world: RockBlockSource) {
    this.group.name = "terrain-body";
    const { width, depth, chunkSize } = world.config;
    for (let chunkZ = 0; chunkZ < depth / chunkSize; chunkZ += 1) {
      for (let chunkX = 0; chunkX < width / chunkSize; chunkX += 1) this.build(chunkX, chunkZ);
    }
  }

  /** Rebuilds the listed chunks ("chunk-x-z"). The world already lists a chunk's neighbour when a block on its edge changes. */
  rebuild(chunkIds: Iterable<string>) {
    for (const id of chunkIds) {
      const match = /^chunk-(d+)-(d+)$/.exec(id);
      if (match) this.build(Number(match[1]), Number(match[2]));
    }
  }

  private build(chunkX: number, chunkZ: number) {
    const id = `${chunkX},${chunkZ}`;
    const mesh = buildRockSurfaceChunk(this.world, chunkX, chunkZ);
    const existing = this.meshes.get(id);
    if (existing) {
      existing.geometry.dispose();
      this.group.remove(existing);
      this.meshes.delete(id);
    }
    if (mesh.triangles === 0) return;
    const object = new THREE.Mesh(createSurfaceGeometry(mesh.positions, mesh.normals, mesh.weights), this.material);
    object.name = `terrain-body-${id}`;
    object.matrixAutoUpdate = false;
    object.receiveShadow = true;
    this.meshes.set(id, object);
    this.group.add(object);
  }

  dispose() {
    for (const mesh of this.meshes.values()) mesh.geometry.dispose();
    this.meshes.clear();
    this.material.dispose();
    this.group.clear();
  }
}
