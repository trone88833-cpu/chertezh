// Окно мира: рендерер three.js с обычным освещением — небо, солнце, тени, отражения неба на
// материалах. three.js здесь — «готовая библиотека, которая помогает рисовать»; всё остальное наше.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { FramePipeline } from './frame/pipeline';
import { LIGHT } from '../config';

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
  /** кадр по слоям (этап 6); выключен — рисуем обычным способом, всё сразу */
  pipeline: FramePipeline | null = null;
  get skyMaterial() {
    return this.sky.material;
  }
  private envRT: THREE.WebGLRenderTarget | null = null;
  transparent = false;
  layers: Record<LayerName, boolean> = { world: true, debug: false, helpers: true, sound: false };
  labelsOn = true;
  w = 1280;
  h = 720;
  pixelRatio = 1;
  /** куда смотрит камера — вокруг этой точки строим тени */
  focus = new THREE.Vector3();
  /** откуда светит главный свет: днём солнце, ночью луна */
  readonly lightDir = new THREE.Vector3();
  weather = { night: false, rain: false };
  private rainFx: THREE.LineSegments | null = null;
  private rainSeed: Float32Array | null = null;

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
    this.sun.shadow.mapSize.set(LIGHT ? 1024 : 4096, LIGHT ? 1024 : 4096);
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
    this.lightDir.copy(this.sunDir);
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

  /** Погода и время суток (этап 5): ночь — луна и тёмное небо, дождь — пасмурно, туман и капли. */
  setWeather(night: boolean, rain: boolean) {
    if (night === this.weather.night && rain === this.weather.rain) return;
    this.weather = { night, rain };
    const u = this.sky.material.uniforms;
    u.turbidity.value = rain ? 12 : 2.6;
    u.rayleigh.value = rain ? 0.6 : night ? 0.5 : 1.1;
    this.setSun(night ? -9 : rain ? 30 : 38, 205);
    if (night) this.lightDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 42), THREE.MathUtils.degToRad(120));
    this.sun.color.set(night ? '#9db3ff' : '#fff0d8');
    this.sun.intensity = night ? (rain ? 0.5 : 0.9) : rain ? 1.1 : 3.4;
    this.hemi.color.set(night ? '#3a4d78' : rain ? '#b7c0c9' : '#c9d8f0');
    this.hemi.groundColor.set(night ? '#0b0d12' : '#5a5044');
    this.hemi.intensity = night ? 1.1 : rain ? 0.6 : 0.22;
    this.scene.environmentIntensity = night ? 0.05 : rain ? 0.22 : 0.3;
    this.renderer.toneMappingExposure = night ? 1.25 : rain ? 0.55 : 0.42;
    this.scene.fog = rain ? new THREE.Fog(night ? '#0b0f16' : '#8e979f', 25, 190) : night ? new THREE.Fog('#05070b', 60, 320) : null;
    if (rain && !this.rainFx) this.makeRain();
    if (this.rainFx) this.rainFx.visible = rain;
  }

  private makeRain() {
    const N = 5000;
    const pos = new Float32Array(N * 6);
    const seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      seed[i * 3] = Math.random() * 60 - 30;
      seed[i * 3 + 1] = Math.random() * 30;
      seed[i * 3 + 2] = Math.random() * 60 - 30;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.LineBasicMaterial({ color: '#c3ccd6', transparent: true, opacity: 0.35, depthWrite: false });
    this.rainFx = new THREE.LineSegments(g, m);
    this.rainFx.frustumCulled = false;
    this.rainSeed = seed;
    this.scene.add(this.rainFx);
  }

  /** капли падают вокруг камеры (только картинка) */
  updateRain(t: number) {
    const r = this.rainFx;
    if (!r || !r.visible || !this.rainSeed) return;
    const s = this.rainSeed;
    const p = (r.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const c = this.camera.position;
    const n = s.length / 3;
    for (let i = 0; i < n; i++) {
      const x = c.x + s[i * 3],
        z = c.z + s[i * 3 + 2];
      const y = Math.max(0, c.y - 8) + ((((s[i * 3 + 1] - t * 9) % 30) + 30) % 30);
      p[i * 6] = x;
      p[i * 6 + 1] = y;
      p[i * 6 + 2] = z;
      p[i * 6 + 3] = x + 0.03;
      p[i * 6 + 4] = y + 0.45;
      p[i * 6 + 5] = z;
    }
    r.geometry.attributes.position.needsUpdate = true;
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
    this.sun.position.copy(this.focus).addScaledVector(this.lightDir, 80);
    if (this.pipeline?.enabled) {
      this.renderer.info.reset();
      const overlay = (['debug', 'helpers', 'sound'] as LayerName[]).filter((k) => this.layers[k]).map((k) => LAYER[k]);
      const ms = this.pipeline.render({ scene: this.scene, camera: this.camera, sky: this.sky, sunDir: this.lightDir, sun: this.sun, hemi: this.hemi, focus: this.focus, envIntensity: this.scene.environmentIntensity, fog: this.scene.fog as THREE.Fog | null, overlayLayers: overlay });
      this.labels.domElement.style.display = this.labelsOn ? '' : 'none';
      if (this.labelsOn) this.labels.render(this.scene, this.camera);
      return ms;
    }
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
