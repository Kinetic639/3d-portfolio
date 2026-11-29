import * as THREE from "three";

/**
 * The world's colour grade (docs/roadmap.md, W1): the painted, saturated
 * palette of the style, applied as the renderer's tone mapping. It runs at
 * the end of every material's fragment shader (models, terrain, sprites),
 * so it costs a few instructions per pixel and no extra pass: no render
 * target, no lost antialiasing, nothing more for phones to do.
 *
 * Steps, in linear light:
 * - exposure;
 * - a soft shoulder: values above `knee` roll off towards 1, so bright sun
 *   on light ground keeps its colour instead of clipping to white;
 * - saturation;
 * - split toning: shadows lean cool, light leans warm.
 *
 * The clear colour (the sky) and the fog are not graded: three.js mixes fog
 * in after tone mapping, in the same colour space as the clear colour, so
 * distant terrain fades into the sky without a seam.
 */
export const GRADE = {
  exposure: 1,
  /** Where the shoulder starts (linear). */
  knee: 0.72,
  saturation: 1.08,
  /** Multiplies the darkest tones... */
  shadowTint: [0.9, 0.97, 1.1] as const,
  /** ...and the lightest; in between they blend by luminance. */
  lightTint: [1.05, 1.0, 0.93] as const,
  /** Luminance at which the tint is fully the light one. */
  lightFrom: 0.65,
};

const f = (value: number) => value.toFixed(4);
const v3 = (value: readonly number[]) => `vec3(${value.map(f).join(", ")})`;

const GRADE_GLSL = /* glsl */ `
  vec3 CustomToneMapping( vec3 color ) {
    color *= toneMappingExposure * ${f(GRADE.exposure)};
    vec3 over = max( color - ${f(GRADE.knee)}, 0.0 );
    color = min( color, ${f(GRADE.knee)} ) + over / ( 1.0 + over / ${f(1 - GRADE.knee)} );
    float luminance = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
    color = max( mix( vec3( luminance ), color, ${f(GRADE.saturation)} ), 0.0 );
    color *= mix( ${v3(GRADE.shadowTint)}, ${v3(GRADE.lightTint)}, smoothstep( 0.0, ${f(GRADE.lightFrom)}, luminance ) );
    return saturate( color );
  }
`;

const PLACEHOLDER = "vec3 CustomToneMapping( vec3 color ) { return color; }";
let installed = false;

/** Puts the grade into three.js's shader chunks. Once per page, before the first shader compiles. */
export function installGrade() {
  if (installed) return;
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (!chunk.includes(PLACEHOLDER)) throw new Error("three.js changed its CustomToneMapping placeholder; update grade.ts.");
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(PLACEHOLDER, GRADE_GLSL);
  installed = true;
}

/** A renderer that draws the world: graded, sRGB output. */
export function configureWorldRenderer(renderer: THREE.WebGLRenderer) {
  installGrade();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1;
}
