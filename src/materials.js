import * as THREE from "three";

import {fittedHeight} from "./proportions.js";

// The skirt softly occludes the upper calves. Use the same rest-space height
// for skin and knit so a tear does not reveal a different lighting boundary.
const hemShade = `vec3 hemShade(float y) {
  return mix(vec3(1.), vec3(.83, .78, .83), smoothstep(.36, .55, y));
}`;
const fade =
  `float legFade(float y) { return 1.0 - smoothstep(${fittedHeight(.805)}, ${fittedHeight(.895)}, y); }`;

// Wrap only the diffuse response to represent a broad source on the rounded
// calves. Wet specular reflection and the fabric absorption remain physical.
function softenLegDiffuse(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',
    THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
      'float dotNL = pow(saturate((dot(geometryNormal,directLight.direction)+.28)/1.28),1.12);'));
}

export function makeSkin() {
  const material = new THREE.MeshStandardMaterial({
    color: "#ecc8bd",
    roughness: 0.84,
    transparent: true,
    side: THREE.FrontSide,
  });
  material.onBeforeCompile = (shader) => {
    softenLegDiffuse(shader);
    shader.vertexShader = "varying float vRestY;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvRestY = position.y;",
    );
    shader.fragmentShader =
      `varying float vRestY;\n${fade}\n${hemShade}\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <alphatest_fragment>",
      "diffuseColor.rgb *= hemShade(vRestY); diffuseColor.a *= legFade(vRestY);\nif (diffuseColor.a < .008) discard;\n#include <alphatest_fragment>",
    );
  };
  material.customProgramCacheKey = () => "silk-skin-v1";
  return material;
}

export function makeFabric(color) {
  const material = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.86,
    metalness: 0,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
    sheen: 0.18,
    sheenRoughness: 0.75,
    sheenColor: "#ece4ed",
    specularIntensity: 0.10,
  });
  const uniforms = {
    uLiquid: { value: new THREE.Color("#ffffff") },
    uLiquidOpacity: { value: 0.72 },
    uWrinkles: { value: 1 },
  };
  material.onBeforeCompile = (shader) => {
    softenLegDiffuse(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      `attribute vec3 aRestNormal; attribute vec3 aRest; attribute float aWet; attribute float aStretch; attribute float aWater; attribute vec2 aYarn;
varying vec3 vRest; varying float vWet; varying float vStretch; varying float vWater; varying vec2 vYarn;
` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
vRest = aRest; vWet = aWet; vStretch = aStretch; vWater = aWater; vYarn = aYarn;
`,
    );
    // Simulation normals are area-weighted per triangle. Near rest, use
    // the artist's smooth normals and fade to the simulated ones on pull.
    shader.vertexShader = shader.vertexShader.replace("#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
      float deformed=smoothstep(.0005,.012,length(position-aRest));
      objectNormal=normalize(mix(aRestNormal,objectNormal,deformed));`);
    shader.fragmentShader =
      `uniform vec3 uLiquid; uniform float uLiquidOpacity; uniform float uWrinkles;
varying vec3 vRest; varying float vWet; varying float vStretch; varying float vWater; varying vec2 vYarn;
${fade}
${hemShade}
float yarnPattern(vec2 uv) {
  vec2 grid = uv * vec2(2100., 1700.);
  grid.x += .5 * mod(floor(grid.y), 2.);
  vec2 cell = abs(fract(grid) - .5);
  vec2 aa = max(fwidth(grid), vec2(.012));
  vec2 lines = 1. - smoothstep(vec2(.09), vec2(.09) + aa, cell);
  return max(lines.x, lines.y);
}
` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
float stretch = clamp(vStretch, 1., 8.);
float knit = yarnPattern(vYarn);
float meshVisibility = 1. - smoothstep(.65, 2.4, length(fwidth(vYarn * 1900.)));
float fibre = mix(.78, mix(.38, 1., knit), meshVisibility);
float wetness = smoothstep(.025, .9, vWet);
float film = smoothstep(.001, .022, vWater);
diffuseColor.rgb *= hemShade(vRest.y) * mix(.92 + .08 * fibre, .53 + .12 * fibre, wetness);
diffuseColor.rgb = mix(diffuseColor.rgb, uLiquid * .82, film * uLiquidOpacity * .74);
diffuseColor.a *= legFade(vRest.y) * mix(1., fibre, meshVisibility * .38) / pow(stretch, .44);
diffuseColor.a = mix(diffuseColor.a, min(.97, diffuseColor.a + .18), wetness);
if (diffuseColor.a < .004) discard;
`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .12, max(wetness, film));",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
float fold = sin(vRest.y * 1050. + sin(vYarn.x * 400.) * 2.4);
float foldEnvelope = clamp((vStretch - 1.) * 1.3, 0., 1.) * uWrinkles;
normal = normalize(normal + vec3(dFdx(fold), dFdy(fold), 0.) * .06 * foldEnvelope);
`,
    );
  };
  material.customProgramCacheKey = () => "silk-knit-wet-v2";
  material.userData.uniforms = uniforms;
  return material;
}

export function makeStage() {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.ShadowMaterial({color: "#151218", opacity: .34, depthWrite: false}),
  );
  floor.material.onBeforeCompile = shader => {
    shader.vertexShader="varying vec2 floorOffset;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nfloorOffset = position.xy;");
    shader.fragmentShader="varying vec2 floorOffset;\n"+shader.fragmentShader.replace(
      "#include <tonemapping_fragment>",
      "gl_FragColor.a *= 1.-smoothstep(.11,.53,length(floorOffset));\n#include <tonemapping_fragment>");
  };
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  return floor;
}
