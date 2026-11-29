import * as THREE from "three";
import { bakedFloat32, bakedInt8, bakedUint8, type BakedWorld } from "@/lib/bake/baked-format";
import { getTerrainAtlas, terrainTileLayer } from "./terrain-material";
import type { TerrainSource } from "./terrain-meshes";

/**
 * The smooth terrain on screen (docs/terrain-plan.md, stage 2): the baked
 * surface mesh (lib/terrain/smooth-surface.ts) with one material that mixes
 * grass, dirt, sand and stone.
 *
 * - Textures are laid in world space, not one tile per block, so flat ground
 *   shows no grid. Walls take theirs from the side they face.
 * - Where materials meet, each vertex says how much of each is there; a
 *   value noise gives every material its own uneven "height", and the higher
 *   one wins near the border (height blending). The border wanders instead
 *   of following the block edge, and stays a border rather than a smear.
 * - Light, grade and fog are the world's, as on the block terrain
 *   (terrain-material.ts), so both look the same under the same sky.
 */
const VERTEX = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>
  #include <fog_pars_vertex>
  attribute vec4 aWeights;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying vec3 vWorldNormal;
  varying vec4 vWeights;
  void main() {
    vWeights = aWeights;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    vWorldNormal = normal;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
    vec4 worldPosition = vec4(vWorld, 1.0);
    vec3 transformedNormal = normalMatrix * normal;
    #include <shadowmap_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  #include <common>
  #include <packing>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  #include <fog_pars_fragment>
  uniform sampler2DArray uAtlas;
  /** Atlas layers: tops of grass, dirt, sand, stone; and the grass's side. */
  uniform float uTop[4];
  uniform float uGrassSide;
  /** Blocks per texture repeat. */
  uniform float uTextureScale;
  /** How far the border wanders (0: straight along the block edge). */
  uniform float uBlendNoise;
  /** How soft the border is: 0 sharp, larger blends wider. */
  uniform float uBlendSoftness;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying vec3 vWorldNormal;
  varying vec4 vWeights;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    return valueNoise(p) * 0.6 + valueNoise(p * 2.3 + 7.1) * 0.3 + valueNoise(p * 5.1 + 3.7) * 0.1;
  }

  vec3 sampleTile(float layer, vec2 uv) {
    return texture(uAtlas, vec3(fract(uv), layer)).rgb;
  }

  void main() {
    vec3 n = normalize(vWorldNormal);
    bool top = n.y > 0.5;
    // World-space coordinates: tops from above, walls from the side they face.
    vec2 uv = top ? vWorld.xz : (abs(n.x) > abs(n.z) ? vec2(vWorld.z, vWorld.y) : vec2(vWorld.x, vWorld.y));
    uv /= uTextureScale;

    // Height blending: every material present gets its own noise height; the highest wins near the border.
    vec2 p = vWorld.xz * 1.35;
    vec4 bump = vec4(fbm(p), fbm(p + 17.3), fbm(p + 41.9), fbm(p + 73.1));
    vec4 present = step(0.002, vWeights);
    vec4 score = vWeights + bump * uBlendNoise * present - (1.0 - present) * 10.0;
    float best = max(max(score.x, score.y), max(score.z, score.w));
    vec4 blend = max(score - best + uBlendSoftness, 0.0) * present;
    blend /= max(dot(blend, vec4(1.0)), 1e-4);

    vec3 base = vec3(0.0);
    base += blend.x * (top ? sampleTile(uTop[0], uv) : sampleTile(uGrassSide, uv));
    base += blend.y * sampleTile(uTop[1], uv);
    base += blend.z * sampleTile(uTop[2], uv);
    base += blend.w * sampleTile(uTop[3], uv);

    vec3 normal = normalize(vNormal);
    vec3 irradiance = ambientLightColor;
    #if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) irradiance += getHemisphereLightIrradiance(hemisphereLights[i], normal);
    #endif
    vec3 direct = vec3(0.0);
    #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      float facing = dot(normal, directionalLights[i].direction);
      direct += directionalLights[i].color * smoothstep(-0.02, 0.22, facing) * mix(0.8, 1.0, clamp(facing, 0.0, 1.0));
    }
    #endif
    direct *= getShadowMask();
    gl_FragColor = vec4(base * (irradiance + direct) * RECIPROCAL_PI, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** Shared settings of the smooth terrain's look. */
export const SMOOTH_TERRAIN_LOOK = { textureScale: 1, blendNoise: 0.55, blendSoftness: 0.12 };

export function createSmoothTerrainMaterial() {
  return new THREE.ShaderMaterial({
    name: "smooth-terrain",
    lights: true,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]),
      uAtlas: { value: getTerrainAtlas().texture },
      uTop: { value: [terrainTileLayer("grass-top"), terrainTileLayer("dirt"), terrainTileLayer("sand-01"), terrainTileLayer("stone-01")] },
      uGrassSide: { value: terrainTileLayer("grass-side") },
      uTextureScale: { value: SMOOTH_TERRAIN_LOOK.textureScale },
      uBlendNoise: { value: SMOOTH_TERRAIN_LOOK.blendNoise },
      uBlendSoftness: { value: SMOOTH_TERRAIN_LOOK.blendSoftness },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
}

/** Adds the baked smooth surface, when the bake has one, to a terrain source. */
export function attachSmoothSurface(source: TerrainSource, baked: BakedWorld): TerrainSource {
  const surface = baked.header.surface;
  if (!surface || surface.triangles === 0) return source;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(bakedFloat32(baked, surface.positions).slice(), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(bakedInt8(baked, surface.normals).slice(), 3, true));
  geometry.setAttribute("aWeights", new THREE.BufferAttribute(bakedUint8(baked, surface.weights).slice(), 4, true));
  geometry.computeBoundingSphere();
  const material = createSmoothTerrainMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "smooth-terrain";
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  source.group.add(mesh);
  const { meshes, triangleCount, dispose } = source;
  source.meshes = () => [...meshes(), mesh];
  source.triangleCount = () => triangleCount() + surface.triangles;
  source.dispose = () => {
    geometry.dispose();
    material.dispose();
    dispose();
  };
  return source;
}
