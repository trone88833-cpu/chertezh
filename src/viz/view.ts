// Окно мира: рендерер three.js с обычным освещением — небо, солнце, тени, отражения неба на
// материалах. three.js здесь — «готовая библиотека, которая помогает рисовать»; всё остальное наше.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/** Слои: мир и отладочные наложения можно включать отдельно. */
export const LAYER = {
  world: 0,
  debug: 1, // отладка: тела физики, кости, точки крепления, путь
  helpers: 2, // сетка редактора, значки
  sound: 3, // значки источников звука
} as const;
export type LayerName = keyof typeof LAYER;

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly labels: CSS2DRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 3000);
  readonly sun = new THREE.DirectionalLight('#fff0d8', 3.4);
  readonly hemi = new THREE.HemisphereLight('#c9d8f0', '#5a5044', 0.22);
  readonly sunDir = new THREE.Vector3();
  private sky: Sky;
  private envRT: THREE.WebGLRenderTarget | null = null;
  transparent = false;
  layers: Record<LayerName, boolean> = { world: true, debug: false, helpers: true, sound: false };
  labelsOn = true;
  w = 1280;
  h = 720;
  pixelRatio = 1;
  /** куда смотрит камера — вокруг этой точки строим тени */
  focus = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.42;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // счётчики команд рисования копим за весь кадр, сбрасываем сами
    this.renderer.info.autoReset = false;

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'labels-layer';
    host.appendChild(this.labels.domElement);

    // небо по физической модели рассеяния (пример three.js)
    this.sky = new Sky();
    this.sky.scale.setScalar(2500);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 2.6;
    u.rayleigh.value = 1.1;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    this.scene.add(this.sky);
    this.setSun(38, 205);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    const sc = this.sun.shadow.camera;
    sc.left = -40;
    sc.right = 40;
    sc.top = 40;
    sc.bottom = -40;
    sc.near = 1;
    sc.far = 200;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.applyLayers();
  }

  /** Положение солнца: высота над горизонтом и азимут в градусах. Освещение от неба пересчитывается. */
  setSun(elevationDeg: number, azimuthDeg: number) {
    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.updateEnvironment();
  }

  /** Освещение от неба на материалах (отражения, рассеянный свет): снимок неба в карту окружения. */
  private updateEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const skyScene = new THREE.Scene();
    const s = new Sky();
    s.scale.setScalar(2500);
    s.material = this.sky.material;
    skyScene.add(s);
    this.envRT?.dispose();
    this.envRT = pmrem.fromScene(skyScene, 0, 0.1, 3000);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();
  }

  resize(w: number, h: number, pixelRatio: number) {
    this.w = w;
    this.h = h;
    this.pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setTransparent(on: boolean) {
    this.transparent = on;
    this.sky.visible = !on;
    this.renderer.setClearColor(0x000000, on ? 0 : 1);
  }

  setLayer(name: LayerName, on: boolean) {
    this.layers[name] = on;
    this.applyLayers();
  }

  applyLayers() {
    this.camera.layers.disableAll();
    for (const k of Object.keys(LAYER) as LayerName[]) if (this.layers[k]) this.camera.layers.enable(LAYER[k]);
  }

  /**
   * Нарисовать кадр и честно замерить его время: дожидаемся, пока видеокарта закончит чужую работу,
   * рисуем и ждём, пока она закончит наш кадр. В профайлер идёт настоящее время кадра.
   */
  render(): number {
    // тени строим вокруг точки, куда смотрит камера
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(this.sunDir, 80);
    const gl = this.renderer.getContext();
    gl.finish();
    this.renderer.info.reset();
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    gl.finish();
    const ms = performance.now() - t0;
    this.labels.domElement.style.display = this.labelsOn ? '' : 'none';
    if (this.labelsOn) this.labels.render(this.scene, this.camera);
    return ms;
  }
}

/** Отправить объект (со всеми детьми) в слой — например, в отладочный. */
export function setLayer(obj: THREE.Object3D, layer: number) {
  obj.traverse((o) => o.layers.set(layer));
}
