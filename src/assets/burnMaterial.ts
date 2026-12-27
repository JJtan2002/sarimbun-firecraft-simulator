import * as THREE from 'three';
import type { ThermalNode } from '../engine/types';

/**
 * Shared GPU thermal atlas dimensions:
 * 16 nodes wide × 128 active fuel items tall (8 KB RGBA UnsignedByte upload
 * at ~15 Hz, 1 compiled PBR shader program shared across all sticks & leaves).
 *
 * Channel packing per texel:
 * - R: scorchFraction (0..1)
 * - G: charFraction (0..1)
 * - B: glowIntensity (0..1, active only on smoldering / flaming / ember nodes)
 * - A: ashFraction (0..1)
 */
export const THERMAL_ATLAS_MAX_NODES = 16;
export const THERMAL_ATLAS_MAX_FUELS = 128;

export interface BurnShaderUniforms {
  uThermalAtlas: { value: THREE.DataTexture };
  uFuelRowIndex: { value: number };
  uNodeCount: { value: number };
  uLocalMinY: { value: number };
  uLocalMaxY: { value: number };
  uEmberPulseTime: { value: number };
  uExposedCoreFactor: { value: number };
  uIsLeafAlphaClip: { value: number };
  uHeatDirLocal: { value: THREE.Vector3 };
  uLeafIgniteUV: { value: THREE.Vector2 };
  uLeafBurnRadius: { value: number };
  uLeafScorchRadius: { value: number };
  uLeafFrontGlow: { value: number };
}

/**
 * Manages row allocation and batched ~15 Hz GPU uploads for the shared
 * `16 × 128` thermal DataTexture.
 */
class ThermalAtlasManager {
  public readonly texture: THREE.DataTexture;
  private readonly data: Uint8Array<ArrayBuffer>;
  private readonly rowByFuelId = new Map<string, number>();
  private readonly usedRows = new Uint8Array(THERMAL_ATLAS_MAX_FUELS);

  constructor() {
    this.data = new Uint8Array(new ArrayBuffer(THERMAL_ATLAS_MAX_NODES * THERMAL_ATLAS_MAX_FUELS * 4));
    this.texture = new THREE.DataTexture(
      this.data,
      THERMAL_ATLAS_MAX_NODES,
      THERMAL_ATLAS_MAX_FUELS,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  allocateRow(fuelId: string): number {
    const existing = this.rowByFuelId.get(fuelId);
    if (existing !== undefined) return existing;
    for (let r = 0; r < THERMAL_ATLAS_MAX_FUELS; r += 1) {
      if (this.usedRows[r] === 0) {
        this.usedRows[r] = 1;
        this.rowByFuelId.set(fuelId, r);
        this.clearRow(r);
        return r;
      }
    }
    return 0;
  }

  releaseRow(fuelId: string): void {
    const r = this.rowByFuelId.get(fuelId);
    if (r === undefined) return;
    this.rowByFuelId.delete(fuelId);
    this.usedRows[r] = 0;
    this.clearRow(r);
  }

  private clearRow(row: number): void {
    const start = row * THERMAL_ATLAS_MAX_NODES * 4;
    this.data.fill(0, start, start + THERMAL_ATLAS_MAX_NODES * 4);
    this.texture.needsUpdate = true;
  }

  /**
   * Packs live `ThermalNode`s for all registered fuels into the `16 × 128`
   * RGBA byte buffer and flags a single GPU texture upload.
   */
  uploadFromNodes(nodesByFuelId: ReadonlyMap<string, ThermalNode[]>): void {
    let dirty = false;
    for (const [fuelId, row] of this.rowByFuelId.entries()) {
      const nodes = nodesByFuelId.get(fuelId);
      if (!nodes || nodes.length === 0) continue;

      const count = Math.min(THERMAL_ATLAS_MAX_NODES, nodes.length);
      const rowOffset = row * THERMAL_ATLAS_MAX_NODES * 4;

      for (let i = 0; i < THERMAL_ATLAS_MAX_NODES; i += 1) {
        const n = nodes[Math.min(i, count - 1)];
        const idx = rowOffset + i * 4;

        const scorch = Math.max(0, Math.min(255, Math.round(n.scorchFraction * 255)));
        const charVal = Math.max(0, Math.min(255, Math.round(n.charFraction * 255)));

        let glow = 0;
        if (n.state === 'flaming') {
          glow = Math.round(Math.min(1, 0.55 + (n.surfaceTempC - 280) / 550) * 255);
        } else if (n.state === 'smoldering') {
          glow = Math.round(Math.min(1, 0.35 + (n.surfaceTempC - 240) / 480) * 255);
        } else if (n.state === 'ember') {
          glow = Math.round(Math.min(1, 0.25 + (n.surfaceTempC - 200) / 500) * 220);
        }

        const ash = n.state === 'ash' ? 255 : n.state === 'ember' ? Math.round(n.charFraction * 110) : 0;

        if (
          this.data[idx] !== scorch ||
          this.data[idx + 1] !== charVal ||
          this.data[idx + 2] !== glow ||
          this.data[idx + 3] !== ash
        ) {
          this.data[idx] = scorch;
          this.data[idx + 1] = charVal;
          this.data[idx + 2] = glow;
          this.data[idx + 3] = ash;
          dirty = true;
        }
      }
    }

    if (dirty) {
      this.texture.needsUpdate = true;
    }
  }
}

export const thermalAtlas = new ThermalAtlasManager();

const VERT_COMMON = /* glsl */ `
uniform sampler2D uThermalAtlas;
uniform float uFuelRowIndex;
uniform float uNodeCount;
uniform float uLocalMinY;
uniform float uLocalMaxY;
uniform float uIsLeafAlphaClip;
varying float vAxisT;
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec2 vLeafUV;
`;

const VERT_BEGIN = /* glsl */ `
#include <begin_vertex>
vAxisT = clamp((position.y - uLocalMinY) / max(0.0001, uLocalMaxY - uLocalMinY), 0.0, 1.0);
vLocalPos = position;
vLocalNormal = normal;
vLeafUV = uv;
if (uIsLeafAlphaClip < 0.5) {
  float sampleU = (vAxisT * max(1.0, uNodeCount - 1.0) + 0.5) / 16.0;
  float sampleV = (uFuelRowIndex + 0.5) / 128.0;
  vec4 vTherm = texture2D(uThermalAtlas, vec2(sampleU, sampleV));
  // Visible wood breakdown: pinch charred waist radially before snap/burn-through
  float pinch = 1.0 - 0.36 * vTherm.g;
  transformed.xz *= pinch;
}
`;

const FRAG_COMMON = /* glsl */ `
uniform sampler2D uThermalAtlas;
uniform float uFuelRowIndex;
uniform float uNodeCount;
uniform float uEmberPulseTime;
uniform float uIsLeafAlphaClip;
uniform vec3 uHeatDirLocal;
uniform vec2 uLeafIgniteUV;
uniform float uLeafBurnRadius;
uniform float uLeafScorchRadius;
uniform float uLeafFrontGlow;
varying float vAxisT;
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec2 vLeafUV;

float burnHash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float burnNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = burnHash2(i);
  float b = burnHash2(i + vec2(1.0, 0.0));
  float c = burnHash2(i + vec2(0.0, 1.0));
  float d = burnHash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float burnFbm2(vec2 p) {
  float v = 0.0;
  v += 0.62 * burnNoise2(p);
  v += 0.38 * burnNoise2(p * 2.13 + vec2(7.1, 3.4));
  return v;
}

float burnHash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float burnNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = burnHash3(i + vec3(0.0, 0.0, 0.0));
  float n100 = burnHash3(i + vec3(1.0, 0.0, 0.0));
  float n010 = burnHash3(i + vec3(0.0, 1.0, 0.0));
  float n110 = burnHash3(i + vec3(1.0, 1.0, 0.0));
  float n001 = burnHash3(i + vec3(0.0, 0.0, 1.0));
  float n101 = burnHash3(i + vec3(1.0, 0.0, 1.0));
  float n011 = burnHash3(i + vec3(0.0, 1.0, 1.0));
  float n111 = burnHash3(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
float burnGlowFactor = 0.0;
vec3 burnEmberTint = vec3(1.0, 0.32, 0.04);

if (uIsLeafAlphaClip > 0.5) {
  // 2D organic radial burn front spreading from the exact match contact point
  float leafNoise = burnFbm2(vLeafUV * 8.5);
  float d = length(vLeafUV - uLeafIgniteUV) + (leafNoise - 0.5) * 0.19;

  if (uLeafBurnRadius > 0.005 && d < uLeafBurnRadius - 0.032) {
    discard;
  }

  // Outer brown-black scorch halo ahead of the glowing front
  if (uLeafScorchRadius > 0.005) {
    float scorchMask = 1.0 - smoothstep(uLeafScorchRadius - 0.06, uLeafScorchRadius + 0.05, d);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.055, 0.04), scorchMask * 0.92);
  }

  // Razor-thin glowing jagged ember rim right on the advancing burn front
  if (uLeafBurnRadius > 0.005 && uLeafFrontGlow > 0.01) {
    float rim = 1.0 - smoothstep(0.0, 0.038, abs(d - uLeafBurnRadius));
    float flicker = 0.85 + 0.15 * sin(uEmberPulseTime * 11.0 + leafNoise * 6.28);
    burnGlowFactor = rim * uLeafFrontGlow * 2.8 * flicker;
    burnEmberTint = mix(vec3(1.0, 0.25, 0.03), vec3(1.0, 0.72, 0.18), rim);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.04, 0.035), rim);
  }
} else {
  // 1D+directional localized scorch, alligator char, ember cracks & ash along stick grain
  float grain = burnNoise3(vLocalPos * vec3(32.0, 9.0, 32.0));
  float cracks = burnNoise3(vLocalPos * vec3(52.0, 26.0, 52.0));
  float perturbedT = clamp(vAxisT + (grain - 0.5) * 0.075, 0.0, 1.0);
  float sampleU = (perturbedT * max(1.0, uNodeCount - 1.0) + 0.5) / 16.0;
  float sampleV = (uFuelRowIndex + 0.5) / 128.0;
  vec4 therm = texture2D(uThermalAtlas, vec2(sampleU, sampleV));

  // Directional underside bias: side facing the heat source scorches & glows first
  float facing = dot(normalize(vLocalNormal), normalize(uHeatDirLocal));
  float sideBias = clamp(0.62 + 0.58 * facing, 0.35, 1.25);

  float localScorch = clamp(therm.r * sideBias + (grain - 0.5) * 0.14 * step(0.02, therm.r), 0.0, 1.0);
  float localChar = clamp(therm.g * sideBias + (grain - 0.5) * 0.12 * step(0.02, therm.g), 0.0, 1.0);
  float localGlow = clamp(therm.b * sideBias, 0.0, 1.0);
  float localAsh = therm.a;

  // Matte dark scorch -> deep alligator char -> pale grey ash
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.075, 0.055), smoothstep(0.04, 0.75, localScorch));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.038, 0.035), smoothstep(0.05, 0.65, localChar));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.54, 0.51), localAsh * 0.85);

  // Glowing orange-red alligator-char cracks strictly confined to hot nodes
  if (localGlow > 0.02) {
    float crackMask = smoothstep(0.32, 0.78, cracks);
    float pulse = 0.84 + 0.16 * sin(uEmberPulseTime * 7.5 + grain * 6.28);
    burnGlowFactor = localGlow * (0.35 + 1.35 * crackMask) * pulse;
    burnEmberTint = mix(vec3(0.95, 0.18, 0.02), vec3(1.0, 0.58, 0.12), crackMask * localGlow);
  }
}
`;

const FRAG_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += burnEmberTint * burnGlowFactor;
`;

/**
 * Attaches the shared GPU localized burn-front shader to a `MeshStandardMaterial`
 * via `onBeforeCompile` (1 compiled program shared across all sticks & leaves).
 */
export function attachBurnMaterialHook(
  material: THREE.MeshStandardMaterial,
  fuelRowIndex: number,
  nodeCount: number,
  localMinY: number,
  localMaxY: number,
  isLeaf: boolean,
): BurnShaderUniforms {
  const uniforms: BurnShaderUniforms = {
    uThermalAtlas: { value: thermalAtlas.texture },
    uFuelRowIndex: { value: fuelRowIndex },
    uNodeCount: { value: nodeCount },
    uLocalMinY: { value: localMinY },
    uLocalMaxY: { value: localMaxY },
    uEmberPulseTime: { value: 0 },
    uExposedCoreFactor: { value: 0 },
    uIsLeafAlphaClip: { value: isLeaf ? 1 : 0 },
    uHeatDirLocal: { value: new THREE.Vector3(0, 0, -1) },
    uLeafIgniteUV: { value: new THREE.Vector2(0.5, 0.5) },
    uLeafBurnRadius: { value: 0 },
    uLeafScorchRadius: { value: 0 },
    uLeafFrontGlow: { value: 0 },
  };

  material.customProgramCacheKey = () => 'sarimbun_burn_v1';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_COMMON}`)
      .replace('#include <begin_vertex>', VERT_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_COMMON}`)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE);
  };
  material.needsUpdate = true;

  return uniforms;
}
