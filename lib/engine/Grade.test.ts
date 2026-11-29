import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DAY_HAZE, Environment, FOG } from "./environment";
import { GRADE, installGrade } from "./grade";

describe("world colour grade", () => {
  it("replaces three.js's custom tone mapping once, with the grade's values", () => {
    installGrade();
    installGrade();
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
    expect(chunk).not.toContain("vec3 CustomToneMapping( vec3 color ) { return color; }");
    expect(chunk.match(/vec3 CustomToneMapping\(/g)).toHaveLength(1);
    expect(chunk).toContain(GRADE.saturation.toFixed(4));
  });
});

describe("world fog", () => {
  it("follows the camera's distance and the sky's colour, day and night", () => {
    const environment = new Environment(new THREE.Scene(), { fog: true });
    environment.fitFog(40);
    expect(environment.fog?.near).toBeCloseTo(40 * FOG.from);
    expect(environment.fog?.far).toBeCloseTo(40 * FOG.to);
    expect(environment.fog?.color.getHex()).toBe(new THREE.Color(DAY_HAZE).getHex());
    environment.setNight(true, true);
    expect(environment.fog?.color.equals(environment.background)).toBe(true);
    expect(environment.fog?.color.getHex()).not.toBe(new THREE.Color(DAY_HAZE).getHex());
  });

  it("is left out where the scene has none (the editor)", () => {
    const scene = new THREE.Scene();
    const environment = new Environment(scene);
    environment.fitFog(40);
    expect(environment.fog).toBeNull();
    expect(scene.fog).toBeNull();
  });
});
