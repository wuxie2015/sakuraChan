import * as THREE from 'three';
import {applyWrapDiffuse} from './toon.js';

export const faceToonSettings = {
  lit: '#f2d8c9',
  roughness: 0.54,
  clearcoat: 0.0,
  clearcoatRoughness: 0.28,
  sheen: 0.26,
  sheenColor: '#ffc6b2',
  wrap: 0.34,
  jawShade: 0.20,
  fringeShadow: 0.20,
  emissive: '#261413',
  emissiveIntensity: 0.02,
};

export function bindFaceCoordinates(geometry) {
  geometry.setAttribute('faceRest', geometry.attributes.position.clone());
}

// Luminous matte-porcelain Japanese figure skin shading: eliminates glossy
// silicone doll highlights and muddy grey shadows around nose/mouth/eyes.
export function faceToon(palette = {}) {
  const settings = { ...faceToonSettings, ...palette };
  const mat = new THREE.MeshPhysicalMaterial({
    name: 'Silk luminous skin',
    color: new THREE.Color(settings.lit),
    vertexColors: true,
    roughness: settings.roughness,
    metalness: 0.0,
    sheen: settings.sheen,
    sheenRoughness: 0.80,
    sheenColor: new THREE.Color(settings.sheenColor),
    clearcoat: settings.clearcoat,
    clearcoatRoughness: settings.clearcoatRoughness,
    specularIntensity: settings.clearcoat > 0 ? 0.55 : 0.14,
    envMapIntensity: settings.clearcoat > 0 ? 0.95 : 0.42,
    emissive: new THREE.Color(settings.emissive),
    emissiveIntensity: settings.emissiveIntensity,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = shader => {
    applyWrapDiffuse(shader, settings.wrap, 'vec3(1.0, 0.76, 0.74)');
    shader.uniforms.uJawShade = { value: settings.jawShade };
    shader.uniforms.uFringeShadow = { value: settings.fringeShadow };
    shader.vertexShader = 'attribute vec3 faceRest;\nvarying vec3 vFaceRest;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvFaceRest = faceRest;',
    );
    shader.fragmentShader = 'uniform float uJawShade, uFringeShadow;\nvarying vec3 vFaceRest;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float underJaw = (1.0 - smoothstep(1.530, 1.568, vFaceRest.y)) * smoothstep(-0.04, 0.05, vFaceRest.z);
      float fringeEdge = 1.635 + 0.004 * cos(vFaceRest.x * 110.0);
      float castFringe = smoothstep(fringeEdge - 0.008, fringeEdge + 0.016, vFaceRest.y) * smoothstep(0.01, 0.05, vFaceRest.z);
      float ao = clamp(uJawShade * underJaw + uFringeShadow * castFringe, 0.0, 0.28);
      // Clean warm rose-lavender tint in subtle forehead/jaw shadows (never grey).
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.90, 0.79, 0.85), ao);`,
    );
  };
  mat.customProgramCacheKey = () => `silk-luminous-face-${settings.roughness}-${settings.clearcoat}-${settings.jawShade}-${settings.fringeShadow}-${settings.emissiveIntensity}`;
  return mat;
}
