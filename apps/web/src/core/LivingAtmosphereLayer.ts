import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
  type Scene,
} from 'three';

const PARTICLE_COUNT = 84;

const VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aSeed;

  uniform float uTime;
  uniform float uOutdoor;
  uniform float uEraMix;
  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec3 pos = position;

    // Deriva orgánica en GPU (0 subidas de buffer en CPU por frame)
    float speed = mix(0.28, 0.52, uOutdoor) * (0.65 + aSeed.x * 0.7);
    float t = uTime * speed + aSeed.y * 6.2831;

    // Exteriores: brisa horizontal suave del valle; 1820: brasas/polvo cálido ascendiendo
    float breezeX = sin(t * 0.7 + aSeed.z * 5.0) * mix(0.35, 0.95, uOutdoor);
    float floatY = sin(t * 0.95 + aSeed.x * 4.0) * 0.42 + uEraMix * mod(uTime * 0.22 + aSeed.z * 3.0, 2.4) * 0.35;
    float swayZ = cos(t * 0.65 + aSeed.y * 5.0) * 0.38;

    pos.x += breezeX;
    pos.y += floatY;
    pos.z += swayZ;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float dist = max(2.5, -mvPos.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 48.0) / dist, 2.0, 14.0);

    // Parpadeo suave natural (motas cruzando haces de sol o luz de velas)
    float twinkle = 0.55 + 0.45 * sin(uTime * (0.9 + aSeed.x * 1.4) + aSeed.y * 12.0);
    vAlpha = twinkle * mix(0.36, 0.62, uEraMix) * (1.0 - smoothstep(6.0, 15.0, dist));
    vWarmth = clamp(uEraMix * 0.7 + aSeed.z * 0.35, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision mediump float;

  uniform vec3 uColorDay;
  uniform vec3 uColor1820;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float soft = 1.0 - smoothstep(0.06, 0.5, d);
    if (soft < 0.01) discard;

    vec3 col = mix(uColorDay, uColor1820, vWarmth);
    gl_FragColor = vec4(col * (soft * vAlpha), soft * vAlpha);
  }
`;

/**
 * LivingAtmosphereLayer — Capa de partículas atmosféricas 3D en 1 solo draw call.
 *
 * Coloca 84 motas de luz solar / polvo colonial en un volumen cilíndrico 3D
 * (radio 5.5 .. 13.5 m) alrededor de la cámara para generar paralaje real al girar
 * y caminar, sin descargar texturas ni usar loops de CPU.
 */
export class LivingAtmosphereLayer {
  private readonly points: Points;
  private readonly geometry: BufferGeometry;
  private readonly material: ShaderMaterial;

  constructor(scene: Scene, pixelRatio = 1) {
    this.geometry = new BufferGeometry();
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const sizes = new Float32Array(PARTICLE_COUNT);
    const seeds = new Float32Array(PARTICLE_COUNT * 3);

    // Distribución determinista (semilla fija para aspecto equilibrado en toda la sala)
    let state = 18170415;
    const rand = (): number => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const angle = (i / PARTICLE_COUNT) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      const radius = 5.5 + rand() * 8.0;
      const y = -3.2 + rand() * 7.2;

      positions[i * 3] = Math.sin(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = -Math.cos(angle) * radius;

      sizes[i] = 0.65 + rand() * 1.15;
      seeds[i * 3] = rand();
      seeds[i * 3 + 1] = rand();
      seeds[i * 3 + 2] = rand();
    }

    this.geometry.setAttribute('position', new BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
    this.geometry.setAttribute('aSeed', new BufferAttribute(seeds, 3));

    this.material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOutdoor: { value: 1 },
        uEraMix: { value: 0 },
        uPixelRatio: { value: Math.min(2, pixelRatio) },
        uColorDay: { value: new Color('#FFF1D4') },
        uColor1820: { value: new Color('#FFB95A') },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });

    this.points = new Points(this.geometry, this.material);
    this.points.name = 'LivingAtmosphereParticles';
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  public update(elapsedSec: number, isOutdoor: boolean, eraMix: number): void {
    this.material.uniforms.uTime!.value = elapsedSec;
    this.material.uniforms.uOutdoor!.value = isOutdoor ? 1.0 : 0.0;
    this.material.uniforms.uEraMix!.value = eraMix;
  }

  public setVisible(visible: boolean): void {
    this.points.visible = visible;
  }

  public dispose(): void {
    this.points.parent?.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}
