import {
  BackSide,
  CylinderGeometry,
  DataTexture,
  NoColorSpace,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type IUniform,
  type Texture,
} from 'three';
import type { PanoramaProjection } from '@visor/shared';

export interface PanoramaShaderUniforms {
  [uniform: string]: IUniform<unknown>;
  uTexPresent: IUniform<Texture>;
  uTex1820: IUniform<Texture>;
  uTexNextPresent: IUniform<Texture>;
  uTexNext1820: IUniform<Texture>;
  /** Mapa de profundidad 2.5D de la sala activa (0 = fondo, 1 = primer plano cercano) */
  uDepthMap: IUniform<Texture>;
  /** Mapa de profundidad 2.5D de la sala destino durante transiciones */
  uNextDepthMap: IUniform<Texture>;
  /** Desplazamiento 3D de paralaje (x = lateral, y = vertical, z = avance caminando 0..1) */
  uParallaxOffset: IUniform<Vector3>;
  /** Intensidad del efecto Relief Parallax 2.5D (0 = plano, ~0.028 = relieve realista) */
  uDepthStrength: IUniform<number>;
  /** 1.0 / vec2(width, height) de la textura activa para Contrast-Adaptive Sharpening */
  uTexelSize: IUniform<Vector2>;
  /** Intensidad de nitidez adaptativa (0.0 .. 0.5) */
  uSharpness: IUniform<number>;
  /** 0.0 = Hoy (Gravedad normal), 1.0 = Antigravedad 1820 */
  uEraMix: IUniform<number>;
  /** 0.0 = Sala actual, 1.0 = Sala siguiente (crossfade + zoom <300ms) */
  uRoomTransition: IUniform<number>;
  /** 0.0 = Nítido normal, 1.0 = Empuje óptico radial al cruzar puerta caminando */
  uMotionBlur: IUniform<number>;
  /** 0.0 = Foto estática, 1.0 = Escena Viva (brisa en hojas/cielo, luz solar y velas) */
  uLivingStrength: IUniform<number>;
  /** 1.0 = Exterior (brisa + sol del valle), 0.0 = Interior (luz cálida de velas/faroles) */
  uOutdoorWeight: IUniform<number>;
  /** Tiempo de shader (avanza en transiciones y en modo Escena Viva 24 fps) */
  uTime: IUniform<number>;
  /** Opacidad del mundo 360° sobre la cámara AR (1.0 = opaco normal, <1.0 = fusión AR) */
  uArOpacity: IUniform<number>;
  /** Radio del Portal Dimensional AR (>= 1.5 = pantalla completa normal, 0.35 = portal) */
  uPortalRadius: IUniform<number>;
  /** Relación de aspecto del viewport para mantener el portal ovalado perfecto */
  uViewportAspect: IUniform<number>;
}

const VERTEX_SHADER = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec2 vNdc;
  void main() {
    vUv = uv;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip;
    vNdc = clip.xy / max(0.0001, clip.w);
  }
`;

/**
 * Fragment Shader Antigravedad HD + Portal Dimensional AR.
 *
 * - `precision highp float`: nitidez 4K sin cuantización de UVs.
 * - `#include <colorspace_fragment>`: fidelidad cromática sRGB real.
 * - Portal AR dorado (`uPortalRadius`) + mezcla `Cámara Real ↔ 360°/1820` (`uArOpacity`)
 *   en el mismo único draw call (0 sobrecarga en móvil).
 */
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uTexPresent;
  uniform sampler2D uTex1820;
  uniform sampler2D uTexNextPresent;
  uniform sampler2D uTexNext1820;
  uniform sampler2D uDepthMap;
  uniform sampler2D uNextDepthMap;
  uniform vec3 uParallaxOffset;
  uniform float uDepthStrength;
  uniform vec2 uTexelSize;
  uniform float uSharpness;
  uniform float uEraMix;
  uniform float uRoomTransition;
  uniform float uMotionBlur;
  uniform float uLivingStrength;
  uniform float uOutdoorWeight;
  uniform float uTime;
  uniform float uArOpacity;
  uniform float uPortalRadius;
  uniform float uViewportAspect;

  varying vec2 vUv;
  varying vec2 vNdc;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 sampleCrisp(sampler2D tex, vec2 uv) {
    vec3 c = texture2D(tex, uv).rgb;
    if (uSharpness <= 0.001) return c;

    vec3 n = texture2D(tex, uv + vec2(0.0, uTexelSize.y)).rgb;
    vec3 s = texture2D(tex, uv - vec2(0.0, uTexelSize.y)).rgb;
    vec3 e = texture2D(tex, uv + vec2(uTexelSize.x, 0.0)).rgb;
    vec3 w = texture2D(tex, uv - vec2(uTexelSize.x, 0.0)).rgb;

    vec3 blur = (n + s + e + w) * 0.25;
    vec3 detail = clamp(c - blur, -0.09, 0.09);
    return max(vec3(0.0), c + detail * uSharpness);
  }

  vec3 sampleSpace(sampler2D texA, sampler2D texB, vec2 uv, float era) {
    vec3 colPresent = sampleCrisp(texA, uv);

    if (era <= 0.002) {
      return colPresent;
    }

    float wavePulse = sin(era * 3.14159265);
    vec2 uv1820 = uv;
    if (wavePulse > 0.02) {
      uv1820 += vec2(0.0, sin(uv.x * 22.0 + uTime * 2.0) * 0.0025 * wavePulse);
    }

    vec3 col1820 = sampleCrisp(texB, uv1820);
    vec3 blended = mix(colPresent, col1820, smoothstep(0.0, 1.0, era));

    vec3 warmGold = vec3(
      dot(blended, vec3(0.393, 0.769, 0.189)),
      dot(blended, vec3(0.349, 0.686, 0.168)),
      dot(blended, vec3(0.272, 0.534, 0.131))
    );
    vec3 archival = mix(blended, warmGold, 0.22) * vec3(1.06, 0.99, 0.89);
    blended = mix(blended, archival, era);

    if (era > 0.2) {
      vec2 grid = floor(uv * vec2(74.0, 36.0));
      float rnd = hash21(grid);
      if (rnd > 0.988) {
        vec2 cellUv = fract(uv * vec2(74.0, 36.0)) - 0.5;
        float glow = 1.0 - smoothstep(0.0, 0.28, length(cellUv));
        blended += vec3(0.96, 0.78, 0.42) * glow * era * 0.45;
      }
    }

    return blended;
  }

  /**
   * Relief Parallax 2.5D en 3 iteraciones suaves:
   * - offset.xy (inclinación/arrastre/cabeza) desplaza columnas, balcón y muebles
   *   en dirección opuesta a las paredes del fondo.
   * - offset.z (avance caminando 0..1) expande el primer plano hacia afuera mucho
   *   más rápido que el fondo/cielo, generando sensación física de atravesar el espacio.
   */
  vec2 applyDepthParallax(sampler2D depthTex, vec2 uv, vec3 offset) {
    float mag = abs(offset.x) + abs(offset.y) + abs(offset.z);
    if (mag < 0.0005 || uDepthStrength <= 0.0001) return uv;

    vec2 fromCenter = uv - 0.5;
    vec2 lateralShift = vec2(offset.x, offset.y) * uDepthStrength;
    vec2 forwardShift = fromCenter * (offset.z * uDepthStrength * 2.45);

    vec2 pUv = uv;
    float d1 = texture2D(depthTex, pUv).r;
    vec2 delta1 = lateralShift * (d1 - 0.35) - forwardShift * d1;
    pUv = clamp(uv + delta1 * 0.45, 0.002, 0.998);

    float d2 = mix(d1, texture2D(depthTex, pUv).r, 0.6);
    vec2 delta2 = lateralShift * (d2 - 0.35) - forwardShift * d2;
    pUv = clamp(uv + delta2 * 0.80, 0.002, 0.998);

    float d3 = mix(d2, texture2D(depthTex, pUv).r, 0.55);
    vec2 delta3 = lateralShift * (d3 - 0.35) - forwardShift * d3;
    return clamp(uv + delta3, 0.002, 0.998);
  }

  void main() {
    vec2 baseUv = vec2(1.0 - vUv.x, vUv.y);

    float zoom = 1.0 - (uRoomTransition * 0.05) - (uMotionBlur * 0.075);
    vec2 zoomedUv = (baseUv - 0.5) * zoom + 0.5;
    vec2 parallaxUv = applyDepthParallax(uDepthMap, zoomedUv, uParallaxOffset);
    vec3 currentCol = sampleSpace(uTexPresent, uTex1820, parallaxUv, uEraMix);

    // Fase 3 · Escena Viva (brisa orgánica SOLO en follaje verde/cielo + luz del valle / velas)
    if (uLivingStrength > 0.01 && uRoomTransition < 0.01) {
      if (uOutdoorWeight > 0.1) {
        float depthSample = texture2D(uDepthMap, parallaxUv).r;
        float leafMask = smoothstep(0.025, 0.11, currentCol.g - max(currentCol.r, currentCol.b));
        float skyMask =
          smoothstep(0.56, 0.74, baseUv.y) *
          (1.0 - smoothstep(0.08, 0.28, depthSample)) *
          smoothstep(-0.04, 0.08, currentCol.b - currentCol.r * 0.86);

        float swayWeight = max(leafMask, skyMask * 0.55) * uLivingStrength * uOutdoorWeight;
        if (swayWeight > 0.01) {
          float leafWaveX =
            sin(parallaxUv.x * 52.0 + uTime * 1.45) * cos(parallaxUv.y * 34.0 + uTime * 0.95);
          float leafWaveY = sin(parallaxUv.x * 38.0 - uTime * 1.15);
          vec2 breezeOffset = vec2(leafWaveX * 0.0017, leafWaveY * 0.0009) * leafMask
                            + vec2(sin(uTime * 0.35 + parallaxUv.y * 6.0) * 0.0012, 0.0) * skyMask;
          vec2 liveUv = clamp(parallaxUv + breezeOffset * uLivingStrength, 0.002, 0.998);
          vec3 liveCol = sampleSpace(uTexPresent, uTex1820, liveUv, uEraMix);
          currentCol = mix(currentCol, liveCol, clamp(swayWeight, 0.0, 1.0));
        }

        // Haces diagonales suaves de luz solar del valle de Tarija (sin pow(0.0) para evitar NaN en GLSL ES)
        float rayDiag = max(0.0, sin((baseUv.x * 5.2 + baseUv.y * 1.6) + sin(uTime * 0.32) * 0.35));
        float sunBeam =
          (rayDiag * rayDiag * rayDiag) *
          smoothstep(0.22, 0.92, baseUv.y) *
          (0.84 + 0.16 * sin(uTime * 0.65));
        vec3 sunTint = mix(vec3(1.0, 0.94, 0.82), vec3(1.0, 0.84, 0.56), uEraMix);
        currentCol += sunTint * sunBeam * 0.045 * uLivingStrength * uOutdoorWeight;
      }

      // Respiración cálida de faroles/velas en interiores (Galería y Dormitorio)
      float indoorWeight = 1.0 - uOutdoorWeight;
      if (indoorWeight > 0.1) {
        float flicker =
          0.5 + 0.32 * sin(uTime * 3.7) + 0.18 * sin(uTime * 6.1 + 1.4);
        float warmGlow = (0.016 + 0.036 * uEraMix) * flicker * uLivingStrength * indoorWeight;
        float wallFalloff = 1.0 - smoothstep(0.25, 0.95, abs(baseUv.y - 0.48));
        currentCol *= 1.0 + vec3(1.15, 0.88, 0.52) * warmGlow * wallFalloff;
      }
    }

    // Empuje óptico radial (Optical Dolly Motion-Blur) al atravesar una puerta caminando
    if (uMotionBlur > 0.005) {
      vec2 radialDir = (baseUv - 0.5) * uMotionBlur * 0.028;
      vec3 tap1 = sampleSpace(uTexPresent, uTex1820, clamp(parallaxUv - radialDir, 0.002, 0.998), uEraMix);
      vec3 tap2 = sampleSpace(uTexPresent, uTex1820, clamp(parallaxUv - radialDir * 2.0, 0.002, 0.998), uEraMix);
      currentCol = (currentCol * 0.46 + tap1 * 0.34 + tap2 * 0.20) + vec3(0.05, 0.038, 0.02) * uMotionBlur;
    }

    if (uRoomTransition > 0.001) {
      float nextZoom = 1.0 + (1.0 - uRoomTransition) * uMotionBlur * 0.04;
      vec2 nextUv = clamp((baseUv - 0.5) * nextZoom + 0.5, 0.002, 0.998);
      vec2 nextParallaxUv = applyDepthParallax(
        uNextDepthMap,
        nextUv,
        vec3(uParallaxOffset.xy * 0.4, (1.0 - uRoomTransition) * -0.25)
      );
      vec3 nextCol = sampleSpace(uTexNextPresent, uTexNext1820, nextParallaxUv, uEraMix);
      currentCol = mix(currentCol, nextCol, smoothstep(0.0, 1.0, uRoomTransition));
    }

    float polarVignette = smoothstep(0.0, 0.09, vUv.y) * (1.0 - smoothstep(0.91, 1.0, vUv.y));
    currentCol *= mix(0.9, 1.0, polarVignette);

    float alpha = uArOpacity;

    // Máscara de Portal Dimensional AR (arco vertical luminoso sobre la cámara real)
    if (uPortalRadius < 1.55) {
      vec2 portalCoords = vec2(vNdc.x * min(uViewportAspect, 1.45), vNdc.y * 0.76);
      float dist = length(portalCoords);
      float inside = 1.0 - smoothstep(uPortalRadius - 0.045, uPortalRadius + 0.015, dist);
      float ring =
        smoothstep(uPortalRadius - 0.055, uPortalRadius - 0.01, dist) *
        (1.0 - smoothstep(uPortalRadius - 0.005, uPortalRadius + 0.04, dist));

      vec3 bronzeHalo = vec3(0.92, 0.72, 0.36) * ring * 1.25;
      currentCol = currentCol * inside + bronzeHalo;
      alpha = clamp(inside * uArOpacity + ring * 0.95, 0.0, 1.0);
    }

    gl_FragColor = vec4(currentCol, alpha);
    #include <colorspace_fragment>
    // Premultiplicación explícita para mezcla limpia WebGL alpha sobre el video de cámara real
    gl_FragColor.rgb *= gl_FragColor.a;
  }
`;

function createPlaceholderTexture(): DataTexture {
  const data = new Uint8Array([14, 14, 16, 255]);
  const tex = new DataTexture(data, 1, 1);
  tex.needsUpdate = true;
  return tex;
}

function createFlatDepthTexture(): DataTexture {
  const data = new Uint8Array([90, 90, 90, 255]);
  const tex = new DataTexture(data, 1, 1);
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPanoramaGeometry(projection: PanoramaProjection): BufferGeometry {
  if (projection.type === 'equirectangular') {
    return new SphereGeometry(projection.radius, 64, 40);
  }

  const hfovRad = (projection.hfovDeg * Math.PI) / 180;
  const arcLength = projection.radius * hfovRad;
  const cylHeight = arcLength / projection.aspectRatio;

  const thetaStart = Math.PI - hfovRad * 0.5;
  return new CylinderGeometry(
    projection.radius,
    projection.radius,
    cylHeight,
    96,
    1,
    true,
    thetaStart,
    hfovRad
  );
}

export function createPanoramaShaderMaterial(): {
  material: ShaderMaterial;
  uniforms: PanoramaShaderUniforms;
  flatDepthTexture: DataTexture;
  disposePlaceholder: () => void;
} {
  const placeholder = createPlaceholderTexture();
  const flatDepthTexture = createFlatDepthTexture();
  const uniforms: PanoramaShaderUniforms = {
    uTexPresent: { value: placeholder },
    uTex1820: { value: placeholder },
    uTexNextPresent: { value: placeholder },
    uTexNext1820: { value: placeholder },
    uDepthMap: { value: flatDepthTexture },
    uNextDepthMap: { value: flatDepthTexture },
    uParallaxOffset: { value: new Vector3(0, 0, 0) },
    uDepthStrength: { value: 0.028 },
    uTexelSize: { value: new Vector2(1 / 2048, 1 / 1024) },
    uSharpness: { value: 0.32 },
    uEraMix: { value: 0.0 },
    uRoomTransition: { value: 0.0 },
    uMotionBlur: { value: 0.0 },
    uLivingStrength: { value: 1.0 },
    uOutdoorWeight: { value: 1.0 },
    uTime: { value: 0.0 },
    uArOpacity: { value: 1.0 },
    uPortalRadius: { value: 2.0 },
    uViewportAspect: { value: 1.0 },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: BackSide,
    depthWrite: false,
    transparent: true,
  });

  return {
    material,
    uniforms,
    flatDepthTexture,
    disposePlaceholder: () => {
      placeholder.dispose();
      flatDepthTexture.dispose();
    },
  };
}
