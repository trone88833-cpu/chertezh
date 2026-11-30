// Холст движка: рендерер three.js, камера, свечение (bloom), слои для чистой картинки,
// прозрачный фон для монтажа. three.js здесь — «готовая библиотека, которая помогает рисовать»;
// всё остальное в движке — наше.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { PAL } from '../config';
import { setLineResolution } from './materials';

/** Слои: их можно включать и выключать для чистой картинки. */
export const LAYER = {
  world: 1, // мир: стол, машины, дома, манекены
  wires: 2, // провода и импульсы
  board: 3, // цеха
  labels: 4, // подписи
  grid: 5, // сетка-подложка
} as const;
export type LayerName = keyof typeof LAYER;

export function setLayer(obj: THREE.Object3D, layer: number) {
  obj.traverse((o) => o.layers.set(layer));
}

const Vignette = {
  uniforms: { tDiffuse: { value: null }, uAmount: { value: 0.55 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uAmount; varying vec2 vUv;
    void main(){ vec4 c=texture2D(tDiffuse,vUv); vec2 d=vUv-0.5; float v=1.0-uAmount*dot(d,d)*1.6; gl_FragColor=vec4(c.rgb*v,c.a);} `,
};

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 2000);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private bgTex: THREE.Texture;
  transparent = false;
  bloomOn = true;
  layers: Record<LayerName, boolean> = { world: true, wires: true, board: true, labels: true, grid: true };
  w = 1920;
  h = 1080;
  pixelRatio = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true, // нужно для покадровой записи
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    // счётчики команд рисования копим за весь кадр (все проходы), сбрасываем сами
    this.renderer.info.autoReset = false;
    this.bgTex = makeBackground();
    this.scene.background = this.bgTex;
    this.scene.fog = new THREE.FogExp2(new THREE.Color(PAL.bg).getHex(), 0.0042);

    const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // светится только то, что ярче 1 (контуры, импульсы); текст и экраны не расплываются
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.9, 0.5, 0.96);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new ShaderPass(Vignette));
    this.composer.addPass(new OutputPass());
    this.applyLayers();
  }

  resize(w: number, h: number, pixelRatio: number) {
    this.w = w;
    this.h = h;
    this.pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    setLineResolution(w, h, pixelRatio);
  }

  setTransparent(on: boolean) {
    this.transparent = on;
    this.scene.background = on ? null : this.bgTex;
    this.renderer.setClearColor(0x000000, on ? 0 : 1);
    (this.scene.fog as THREE.FogExp2).density = on ? 0 : 0.0042;
  }

  setLayer(name: LayerName, on: boolean) {
    this.layers[name] = on;
    this.applyLayers();
  }

  applyLayers() {
    this.camera.layers.set(0);
    for (const k of Object.keys(LAYER) as LayerName[]) if (this.layers[k]) this.camera.layers.enable(LAYER[k]);
  }

  /**
   * Нарисовать кадр и честно замерить его время: сначала дожидаемся, пока видеокарта закончит
   * чужую работу (прошлый кадр, снимок экрана), потом рисуем и ждём, пока видеокарта закончит наш кадр.
   * Так в полоску 33 мс попадает настоящее время кадра, а не только время отправки команд.
   */
  render(): number {
    const gl = this.renderer.getContext();
    gl.finish();
    this.renderer.info.reset();
    const t0 = performance.now();
    if (this.transparent || !this.bloomOn) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
    gl.finish();
    return performance.now() - t0;
  }
}

/** Фон: почти чёрный с синевой, к низу чуть светлее — глубина без пятен. */
function makeBackground(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#02040a');
  grd.addColorStop(0.55, PAL.bg);
  grd.addColorStop(1, PAL.bg2);
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
