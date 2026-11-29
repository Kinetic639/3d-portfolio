import * as THREE from "three";
import { bakedFloat32, bakedInt8, bakedUint8, type BakedWorld } from "@/lib/bake/baked-format";
import type { TerrainSource } from "./terrain-meshes";

/**
 * The rock a bake built on the map's walls (lib/terrain/cliffs.ts), as one
 * mesh in the terrain group. Flat-shaded, coloured per stone, lit by the
 * world's sun and sky like the models, so it takes the same grade and fog.
 */
export function attachCliffs(source: TerrainSource, baked: BakedWorld): TerrainSource {
  const cliffs = baked.header.cliffs;
  if (!cliffs || cliffs.triangles === 0) return source;
  const geometry = new THREE.BufferGeometry();
  // Copies: the file's data may be handed to a worker afterwards.
  geometry.setAttribute("position", new THREE.BufferAttribute(bakedFloat32(baked, cliffs.positions).slice(), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(bakedInt8(baked, cliffs.normals).slice(), 3, true));
  geometry.setAttribute("color", new THREE.BufferAttribute(bakedUint8(baked, cliffs.colors).slice(), 3, true));
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.name = "cliffs";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "cliffs";
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  source.group.add(mesh);

  const { meshes, triangleCount, dispose } = source;
  source.meshes = () => [...meshes(), mesh];
  source.triangleCount = () => triangleCount() + cliffs.triangles;
  source.dispose = () => {
    geometry.dispose();
    material.dispose();
    dispose();
  };
  return source;
}
