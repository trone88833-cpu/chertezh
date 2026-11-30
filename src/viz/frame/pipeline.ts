// Кадр по слоям (этап 6) — свой конвейер кадра вместо «нарисуй всё сразу». Шаги — по открытому
// разбору Адриана Курража (2015), в нашем упрощённом виде:
//   1. отражения: снимок квартала в 6 сторон 128×128 — без людей и машин;
//   2. тени от солнца (карта глубины из солнца);
//   3. пруд: квартал вверх ногами в картинку 240×120;
//   4. слои (G-буфер): цвет, нормали и блеск, пометки «чья точка», глубина;
//   5. небо — одной командой, огромный купол;
//   6. свет и туман (+ режим новых игр: отражения лучами — луч может упереться даже в то, что за кадром);
//   7. залечивание шахматки (дальние дома при смене подробности рисуются через точку);
//   8. прозрачное (стёкла, капли дождя);
//   9. привыкание глаза (средняя яркость; к свету — быстро, к темноте — медленно);
//  10. формула цвета Хейбла (Uncharted 2), блики солнца, искажение линзы;
//  11. сглаживание FXAA.
// Каждый шаг замеряется честно: ждём видеокарту до и после (gl.finish).
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ADAPT_FRAG, DEPTH_COPY_FRAG, DOWN_FRAG, FINAL_FRAG, FULL_VERT, FXAA_FRAG, GB_FRAG, GB_VERT, HEAL_FRAG, LIGHT_FRAG, LUM_FRAG, MAX_BOXES, MAX_CAPS } from './shaders';

export type PassId = 'cube' | 'shadow' | 'pond' | 'gbuf' | 'sky' | 'light' | 'heal' | 'trans' | 'adapt' | 'final' | 'fxaa';
export type PassStat = { id: PassId; name: string; ms: number; calls: number; note?: string };
export const PASS_NAMES: Record<PassId, string> = {
  cube: 'Отражения: 6 сторон 128×128',
  shadow: 'Тени от солнца',
  pond: 'Пруд 240×120 вверх ногами',
  gbuf: 'Слои: цвет, нормали, пометки, глубина',
  sky: 'Небо — один купол',
  light: 'Свет, отражения, туман',
  heal: 'Залечивание шахматки',
  trans: 'Прозрачное: стёкла, дождь',
  adapt: 'Привыкание глаза',
  final: 'Формула цвета, блики, линза',
  fxaa: 'Сглаживание FXAA',
};
export const VIEWS = ['итог', 'цвет', 'нормали', 'глубина', 'пометки', 'отражения 6 сторон', 'пруд 240×120'] as const;

/** пометки «чья точка»: у каждой точки кадра — номер того, чья она (небо, дом, человек…) */
export const TAGS = ['небо', 'земля', 'дорога', 'дом', 'дерево', 'человек', 'машина', 'вода', 'стекло', 'железо', 'дальний дом', 'прочее'] as const;
export const TAG_COLORS = ['#1b2433', '#5f8f3a', '#4a4f57', '#c9b48a', '#2f7d4a', '#ff7a59', '#4c9bff', '#3cc6e8', '#b8f0ff', '#8a8f98', '#d8a0ff', '#777777'];

export type FrameOpts = {
  tone: 0 | 1 | 2; // 0 Хейбл, 1 ACES, 2 без формулы
  adapt: boolean;
  shadows: boolean;
  env: boolean;
  pond: boolean;
  heal: boolean;
  fog: boolean;
  flare: boolean;
  fxaa: boolean;
  ca: boolean;
  rays: boolean;
  slowLod: boolean;
};

/** что нужно конвейеру от мира */
export type FrameWorld = {
  /** люди и машины — их не бывает в отражениях 6 сторон */
  actors: () => THREE.Object3D[];
  /** где снимать отражения (обычно над машиной игрока) */
  probeAt: () => THREE.Vector3 | null;
  /** пруд: его поверхность */
  pond: () => THREE.Mesh | null;
  /** коробки для лучей (дома, контейнер, тоннель): min, max и серый цвет */
  boxes: () => { min: THREE.Vector3; max: THREE.Vector3; grey: number }[];
  /** тоннель: внутри почти нет света с неба */
  tunnel: () => { min: THREE.Vector3; max: THREE.Vector3 } | null;
};

type GUniforms = Record<string, THREE.IUniform>;

function fullMat(frag: string, uniforms: GUniforms, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
}

export class FramePipeline {
  enabled = false;
  opts: FrameOpts = { tone: 0, adapt: true, shadows: true, env: true, pond: true, heal: true, fog: true, flare: true, fxaa: true, ca: true, rays: false, slowLod: false };
  view = 0;
  stats: PassStat[] = [];
  total = 0;
  frame = 0;
  adaptedLum = 0;
  cubeAge = 0;
  targets = 0;
  textures = 0;
  readonly world: FrameWorld;

  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private gbuf!: THREE.WebGLRenderTarget;
  private lit: THREE.WebGLRenderTarget[] = [];
  private color!: THREE.WebGLRenderTarget;
  private skyRT!: THREE.WebGLRenderTarget;
  private ldr!: THREE.WebGLRenderTarget;
  private shadowRT: THREE.WebGLRenderTarget;
  private shadowCam = new THREE.OrthographicCamera(-40, 40, 40, -40, 1, 220);
  private cubeRT: THREE.WebGLCubeRenderTarget;
  private cubeCam: THREE.CubeCamera;
  private cubePos = new THREE.Vector3(1e9, 0, 0);
  private pondRT: THREE.WebGLRenderTarget;
  private pondCam = new THREE.PerspectiveCamera();
  private pondMat = new THREE.Matrix4();
  private lum: THREE.WebGLRenderTarget[] = [];
  private adapt: THREE.WebGLRenderTarget[] = [];
  private skyScene = new THREE.Scene();
  private gmats = new WeakMap<THREE.Object3D, THREE.ShaderMaterial | THREE.ShaderMaterial[]>();
  private depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  private mLight: THREE.ShaderMaterial;
  private mDepth: THREE.ShaderMaterial;
  private mHeal: THREE.ShaderMaterial;
  private mLum: THREE.ShaderMaterial;
  private mDown: THREE.ShaderMaterial;
  private mAdapt: THREE.ShaderMaterial;
  private mFinal: THREE.ShaderMaterial;
  private mFxaa: THREE.ShaderMaterial;
  private w = 2;
  private h = 2;
  private lastT = performance.now();
  private resetAdapt = true;
  private capA: THREE.Vector4[] = Array.from({ length: MAX_CAPS }, () => new THREE.Vector4());
  private capB: THREE.Vector4[] = Array.from({ length: MAX_CAPS }, () => new THREE.Vector4());
  private boxMin: THREE.Vector4[] = Array.from({ length: MAX_BOXES }, () => new THREE.Vector4());
  private boxMax: THREE.Vector4[] = Array.from({ length: MAX_BOXES }, () => new THREE.Vector4());

  constructor(
    private renderer: THREE.WebGLRenderer,
    skyMaterial: THREE.Material,
    world: FrameWorld,
  ) {
    this.world = world;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const sky = new Sky();
    sky.scale.setScalar(2500);
    sky.material = skyMaterial as THREE.ShaderMaterial;
    this.skyScene.add(sky);
    this.shadowRT = new THREE.WebGLRenderTarget(2048, 2048, { depthTexture: new THREE.DepthTexture(2048, 2048) });
    this.cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.3, 900, this.cubeRT);
    this.pondRT = new THREE.WebGLRenderTarget(240, 120, { type: THREE.HalfFloatType });
    for (const n of [64, 16, 4, 1]) this.lum.push(new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));
    for (let i = 0; i < 2; i++) this.adapt.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));

    const u = (v: unknown) => ({ value: v });
    this.mLight = fullMat(LIGHT_FRAG, {
      tAlbedo: u(null), tNormal: u(null), tTag: u(null), tDepth: u(null), tShadow: u(this.shadowRT.depthTexture), tEnv: u(this.cubeRT.texture), tPond: u(this.pondRT.texture), tPrevRefl: u(null), tSky: u(null),
      uInvProj: u(new THREE.Matrix4()), uInvView: u(new THREE.Matrix4()), uShadowMat: u(new THREE.Matrix4()), uPondMat: u(this.pondMat), uCam: u(new THREE.Vector3()),
      uSunDir: u(new THREE.Vector3()), uSunColor: u(new THREE.Color()), uHemiSky: u(new THREE.Color()), uHemiGround: u(new THREE.Color()), uEnvIntensity: u(1),
      uShadowOn: u(1), uShadowTexel: u(1 / 2048), uEnvOn: u(1), uPondOn: u(1), uFogOn: u(1), uFogDensity: u(0.004), uFogColor: u(new THREE.Color()),
      uRays: u(0), uFrame: u(0), uCapN: u(0), uCapA: u(this.capA), uCapB: u(this.capB), uBoxN: u(0), uBoxMin: u(this.boxMin), uBoxMax: u(this.boxMax),
      uTunMin: u(new THREE.Vector3(1e9, 1e9, 1e9)), uTunMax: u(new THREE.Vector3(-1e9, -1e9, -1e9)),
    });
    this.mDepth = fullMat(DEPTH_COPY_FRAG, { tDepth: u(null) }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, colorWrite: false });
    this.mHeal = fullMat(HEAL_FRAG, { tColor: u(null), tTag: u(null), uTexel: u(new THREE.Vector2()), uOn: u(1) });
    this.mLum = fullMat(LUM_FRAG, { tColor: u(null) });
    this.mDown = fullMat(DOWN_FRAG, { tColor: u(null), uTexel: u(new THREE.Vector2()) });
    this.mAdapt = fullMat(ADAPT_FRAG, { tCur: u(null), tPrev: u(null), uDt: u(0.016), uReset: u(1) });
    this.mFinal = fullMat(FINAL_FRAG, {
      tColor: u(null), tAlbedo: u(null), tNormal: u(null), tTag: u(null), tDepth: u(null), tAdapt: u(null), tPond: u(this.pondRT.texture), tEnv: u(this.cubeRT.texture),
      uExposure: u(1), uRefLum: u(0.45), uAdaptOn: u(1), uTone: u(0), uFlareOn: u(1), uSunScreen: u(new THREE.Vector3()), uAspect: u(1), uCAOn: u(1), uView: u(0), uNear: u(0.05), uFar: u(3000),
      uTagColors: u(TAG_COLORS.map((c) => new THREE.Color(c))),
    });
    this.mFxaa = fullMat(FXAA_FRAG, { tColor: u(null), uTexel: u(new THREE.Vector2()), uOn: u(1) });
    // тоннель: внутрь почти не попадает свет неба — добавим к шейдеру света
    this.mLight.fragmentShader = this.mLight.fragmentShader
      .replace('in vec2 vUv;', 'uniform vec3 uTunMin;\nuniform vec3 uTunMax;\nin vec2 vUv;')
      .replace('vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);', 'vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);\n  if (all(greaterThan(wp, uTunMin)) && all(lessThan(wp, uTunMax))) hemi *= 0.08;');
    this.setSize(2, 2);
  }

  setSize(w: number, h: number) {
    w = Math.max(2, Math.floor(w));
    h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h && this.gbuf) return;
    this.w = w;
    this.h = h;
    this.gbuf?.dispose();
    this.color?.dispose();
    this.skyRT?.dispose();
    this.ldr?.dispose();
    for (const l of this.lit) l.dispose();
    this.gbuf = new THREE.WebGLRenderTarget(w, h, { count: 3, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h) });
    this.lit = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType }));
    this.color = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.skyRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.ldr = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType });
    this.resetAdapt = true;
  }

  /** материал слоёв для меша: цвет, карта, блеск, пометка — берём из его обычного материала */
  private gmatFor(mesh: THREE.Mesh) {
    let g = this.gmats.get(mesh);
    const src = mesh.material;
    const make = () =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: GB_VERT,
        fragmentShader: GB_FRAG,
        uniforms: { uColor: { value: new THREE.Color() }, uMap: { value: null }, uHasMap: { value: 0 }, uRough: { value: 0.7 }, uMetal: { value: 0 }, uTag: { value: 11 }, uFlags: { value: 0 }, uChecker: { value: 0 }, uEmissive: { value: 0 }, uAlphaTest: { value: 0 } },
      });
    if (!g || Array.isArray(g) !== Array.isArray(src) || (Array.isArray(g) && Array.isArray(src) && g.length !== src.length)) {
      g = Array.isArray(src) ? src.map(make) : make();
      this.gmats.set(mesh, g);
    }
    const tag = this.tagOf(mesh);
    const checker = (mesh.userData.checker as number | undefined) ?? 0;
    const fill = (gm: THREE.ShaderMaterial, m: THREE.Material) => {
      const s = m as THREE.MeshStandardMaterial & { clearcoat?: number };
      const U = gm.uniforms;
      (U.uColor.value as THREE.Color).copy(s.color ?? new THREE.Color(1, 1, 1));
      U.uMap.value = s.map ?? null;
      U.uHasMap.value = s.map ? 1 : 0;
      U.uRough.value = s.roughness ?? 0.8;
      U.uMetal.value = s.metalness ?? 0;
      U.uTag.value = tag.id;
      let flags = tag.flags;
      if ((s.metalness ?? 0) > 0.5) flags |= 1;
      // лак на краске машины: зеркальный слой поверх цвета
      if ((s.clearcoat ?? 0) > 0.5) flags |= 1 | 8;
      U.uFlags.value = flags;
      U.uChecker.value = checker;
      U.uEmissive.value = s.emissive ? (s.emissive.r + s.emissive.g + s.emissive.b) / 3 * (s.emissiveIntensity ?? 1) : 0;
      U.uAlphaTest.value = s.alphaTest ?? 0;
      gm.side = m.side;
    };
    if (Array.isArray(g)) g.forEach((gm, i) => fill(gm, (src as THREE.Material[])[i]));
    else fill(g, src as THREE.Material);
    return g;
  }

  private tagOf(o: THREE.Object3D): { id: number; flags: number } {
    const cached = o.userData.gtag as { id: number; flags: number } | undefined;
    if (cached) return cached;
    let kind = 'прочее';
    for (let p: THREE.Object3D | null = o; p; p = p.parent)
      if (p.userData.kind) {
        kind = p.userData.kind as string;
        break;
      }
    const id = Math.max(0, TAGS.indexOf(kind as (typeof TAGS)[number]));
    const flags = kind === 'вода' ? 3 : kind === 'стекло' ? 1 : 0;
    const t = { id: id || 11, flags };
    o.userData.gtag = t;
    return t;
  }

  private isTransparent(m: THREE.Mesh) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    return mats.some((x) => x.transparent && (x.opacity < 0.99 || !(x as THREE.MeshStandardMaterial).alphaTest));
  }

  private time(id: PassId, fn: () => void) {
    const gl = this.renderer.getContext();
    const info = this.renderer.info.render;
    gl.finish();
    const c0 = info.calls;
    const t0 = performance.now();
    fn();
    gl.finish();
    this.stats.push({ id, name: PASS_NAMES[id], ms: performance.now() - t0, calls: info.calls - c0 });
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear = false) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear();
    this.renderer.render(this.quadScene, this.quadCam);
  }

  /** Нарисовать кадр по слоям. Возвращает полное время кадра, мс. */
  render(o: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; sky: THREE.Object3D; sunDir: THREE.Vector3; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; focus: THREE.Vector3; envIntensity: number; fog: THREE.Fog | null; overlayLayers: number[] }) {
    const r = this.renderer;
    const { scene, camera } = o;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    this.frame++;
    this.stats = [];
    const autoClear = r.autoClear;
    const toneMapping = r.toneMapping;
    r.autoClear = false;
    r.toneMapping = THREE.NoToneMapping;
    r.setClearColor(0x000000, 0);
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    this.setSize(size.x, size.y);
    const camLayers = camera.layers.mask;
    camera.layers.set(0);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    const t0 = performance.now();

    // список того, что рисуется
    const opaque: THREE.Mesh[] = [];
    const trans: THREE.Object3D[] = [];
    const other: THREE.Object3D[] = [];
    scene.traverse((ob) => {
      if (ob === o.sky) return;
      const m = ob as THREE.Mesh;
      if (m.isMesh) (this.isTransparent(m) ? trans : opaque).push(m);
      else if ((ob as THREE.Line).isLine || (ob as THREE.Points).isPoints) (ob.layers.test(camera.layers) ? trans : other).push(ob);
    });
    const vis = new Map<THREE.Object3D, boolean>();
    const hide = (list: THREE.Object3D[]) => list.forEach((x) => (vis.set(x, x.visible), (x.visible = false)));
    const restore = () => {
      vis.forEach((v, x) => (x.visible = v));
      vis.clear();
    };
    const skyVis = o.sky.visible;
    o.sky.visible = false;

    // 1. отражения 6 сторон — без людей и машин (каждые 20 кадров или когда машина уехала)
    const probe = this.world.probeAt() ?? camera.position;
    this.cubeAge++;
    if (this.opts.env && (this.cubeAge > 20 || probe.distanceTo(this.cubePos) > 3)) {
      this.time('cube', () => {
        o.sky.visible = true;
        hide(this.world.actors());
        hide(trans.filter((x) => !(x as THREE.Mesh).isMesh));
        this.cubeCam.position.copy(probe).add(new THREE.Vector3(0, 1.4, 0));
        this.cubeCam.update(r, scene);
        restore();
        o.sky.visible = false;
      });
      this.cubeAge = 0;
      this.cubePos.copy(probe);
    } else this.stats.push({ id: 'cube', name: PASS_NAMES.cube, ms: 0, calls: 0, note: this.opts.env ? `снят ${this.cubeAge} кадров назад` : 'выкл' });

    // 2. тени от солнца
    const sc = this.shadowCam;
    sc.position.copy(o.focus).addScaledVector(o.sunDir, 100);
    sc.lookAt(o.focus);
    sc.updateMatrixWorld();
    if (this.opts.shadows)
      this.time('shadow', () => {
        hide(trans);
        hide(other);
        scene.overrideMaterial = this.depthOnly;
        r.setRenderTarget(this.shadowRT);
        r.clear();
        r.render(scene, sc);
        scene.overrideMaterial = null;
        restore();
      });
    if (!this.opts.shadows) this.stats.push({ id: 'shadow', name: PASS_NAMES.shadow, ms: 0, calls: 0, note: 'выкл' });
    const shadowMat = new THREE.Matrix4().multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);

    // 3. пруд: квартал вверх ногами в маленькую картинку 240×120
    const pond = this.world.pond();
    if (pond && this.opts.pond)
      this.time('pond', () => {
        this.renderPond(scene, camera, pond, o.sky, trans);
      });

    if (!pond || !this.opts.pond) this.stats.push({ id: 'pond', name: PASS_NAMES.pond, ms: 0, calls: 0, note: pond ? 'выкл' : 'нет пруда' });
    // 4. слои
    this.time('gbuf', () => {
      hide(trans);
      hide(other);
      const saved = opaque.map((m) => [m, m.material] as const);
      for (const m of opaque) m.material = this.gmatFor(m) as THREE.Material | THREE.Material[];
      r.setRenderTarget(this.gbuf);
      r.clear();
      r.render(scene, camera);
      for (const [m, mat] of saved) m.material = mat;
      restore();
    });

    const [litCur, litPrev] = this.frame % 2 ? [this.lit[0], this.lit[1]] : [this.lit[1], this.lit[0]];
    // 5. небо — одна команда
    this.time('sky', () => {
      r.setRenderTarget(this.skyRT);
      r.clear();
      r.render(this.skyScene, camera);
    });

    // 6. свет, отражения, туман
    const L = this.mLight.uniforms;
    this.time('light', () => {
      L.tAlbedo.value = this.gbuf.textures[0];
      L.tNormal.value = this.gbuf.textures[1];
      L.tTag.value = this.gbuf.textures[2];
      L.tDepth.value = this.gbuf.depthTexture;
      L.tPrevRefl.value = litPrev.textures[1];
      L.tSky.value = this.skyRT.texture;
      (L.uInvProj.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      (L.uInvView.value as THREE.Matrix4).copy(camera.matrixWorld);
      (L.uShadowMat.value as THREE.Matrix4).copy(shadowMat);
      (L.uCam.value as THREE.Vector3).copy(camera.position);
      (L.uSunDir.value as THREE.Vector3).copy(o.sunDir).normalize();
      (L.uSunColor.value as THREE.Color).copy(o.sun.color).multiplyScalar(o.sun.intensity);
      (L.uHemiSky.value as THREE.Color).copy(o.hemi.color).multiplyScalar(o.hemi.intensity);
      (L.uHemiGround.value as THREE.Color).copy(o.hemi.groundColor).multiplyScalar(o.hemi.intensity);
      L.uEnvIntensity.value = o.envIntensity * 3.2;
      L.uShadowOn.value = this.opts.shadows ? 1 : 0;
      L.uEnvOn.value = this.opts.env ? 1 : 0;
      L.uPondOn.value = this.opts.pond ? 1 : 0;
      const fogOn = this.opts.fog;
      L.uFogOn.value = fogOn ? 1 : 0;
      L.uFogDensity.value = o.fog ? 2.2 / o.fog.far : 0.0045;
      (L.uFogColor.value as THREE.Color).copy(o.fog ? o.fog.color : new THREE.Color('#b9c6d6')).multiplyScalar(o.fog ? 1 : 1.6);
      L.uRays.value = this.opts.rays ? 1 : 0;
      L.uFrame.value = this.frame;
      const tun = this.world.tunnel();
      (L.uTunMin.value as THREE.Vector3).copy(tun ? tun.min : new THREE.Vector3(1e9, 1e9, 1e9));
      (L.uTunMax.value as THREE.Vector3).copy(tun ? tun.max : new THREE.Vector3(-1e9, -1e9, -1e9));
      if (this.opts.rays) this.fillRays(scene);
      this.pass(this.mLight, litCur, true);
    });

    // 7. залечивание шахматки → цель цвета
    this.time('heal', () => {
      const H = this.mHeal.uniforms;
      H.tColor.value = litCur.textures[0];
      H.tTag.value = this.gbuf.textures[2];
      (H.uTexel.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
      H.uOn.value = this.opts.heal ? 1 : 0;
      r.setRenderTarget(this.color);
      r.clear();
      this.pass(this.mHeal, this.color);
      this.mDepth.uniforms.tDepth.value = this.gbuf.depthTexture;
      this.pass(this.mDepth, this.color);
    });

    // 8. прозрачное — обычным способом поверх, с глубиной слоёв
    this.time('trans', () => {
      hide(opaque);
      hide(other);
      r.setRenderTarget(this.color);
      r.render(scene, camera);
      restore();
    });

    // 9. привыкание глаза
    const [adCur, adPrev] = this.frame % 2 ? [this.adapt[0], this.adapt[1]] : [this.adapt[1], this.adapt[0]];
    this.time('adapt', () => {
      this.mLum.uniforms.tColor.value = this.color.texture;
      this.pass(this.mLum, this.lum[0], true);
      for (let i = 1; i < this.lum.length; i++) {
        this.mDown.uniforms.tColor.value = this.lum[i - 1].texture;
        (this.mDown.uniforms.uTexel.value as THREE.Vector2).set(1 / this.lum[i - 1].width, 1 / this.lum[i - 1].height);
        this.pass(this.mDown, this.lum[i], true);
      }
      const A = this.mAdapt.uniforms;
      A.tCur.value = this.lum[this.lum.length - 1].texture;
      A.tPrev.value = adPrev.texture;
      A.uDt.value = dt;
      A.uReset.value = this.resetAdapt ? 1 : 0;
      this.pass(this.mAdapt, adCur, true);
      this.resetAdapt = false;
    });
    if (this.frame % 15 === 0) {
      const buf = new Uint16Array(4);
      r.readRenderTargetPixels(adCur, 0, 0, 1, 1, buf);
      this.adaptedLum = THREE.DataUtils.fromHalfFloat(buf[0]);
    }

    // 10. формула цвета, блики, линза (или вид отдельного слоя)
    this.time('final', () => {
      const F = this.mFinal.uniforms;
      F.tColor.value = this.color.texture;
      F.tAlbedo.value = this.gbuf.textures[0];
      F.tNormal.value = this.gbuf.textures[1];
      F.tTag.value = this.gbuf.textures[2];
      F.tDepth.value = this.gbuf.depthTexture;
      F.tAdapt.value = adCur.texture;
      F.uExposure.value = this.opts.tone === 0 ? 1.1 : this.opts.tone === 1 ? 0.45 : 0.6;
      F.uAdaptOn.value = this.opts.adapt ? 1 : 0;
      F.uTone.value = this.opts.tone;
      F.uFlareOn.value = this.opts.flare ? 1 : 0;
      F.uCAOn.value = this.opts.ca ? 1 : 0;
      F.uView.value = this.view;
      F.uNear.value = camera.near;
      F.uFar.value = camera.far;
      F.uAspect.value = this.w / this.h;
      (F.uSunScreen.value as THREE.Vector3).copy(this.sunScreen(camera, o.sunDir));
      this.pass(this.mFinal, this.ldr, true);
    });

    // 11. сглаживание → экран
    this.time('fxaa', () => {
      const X = this.mFxaa.uniforms;
      X.tColor.value = this.ldr.texture;
      (X.uTexel.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
      X.uOn.value = this.opts.fxaa ? 1 : 0;
      this.pass(this.mFxaa, null, true);
    });
    this.total = performance.now() - t0;

    // отладочные слои редактора поверх (сетка, тела физики, значки звука) — вне замера кадра
    o.sky.visible = skyVis;
    if (o.overlayLayers.length) {
      camera.layers.disableAll();
      for (const l of o.overlayLayers) camera.layers.enable(l);
      r.clearDepth();
      r.render(scene, camera);
    }
    camera.layers.mask = camLayers;
    r.autoClear = autoClear;
    r.toneMapping = toneMapping;
    r.setRenderTarget(null);
    this.targets = 12 + 6;
    this.textures = r.info.memory.textures;
    return this.total;
  }

  private renderPond(scene: THREE.Scene, camera: THREE.PerspectiveCamera, pond: THREE.Mesh, sky: THREE.Object3D, trans: THREE.Object3D[]) {
    const n = new THREE.Vector3(0, 1, 0);
    const pp = new THREE.Vector3().setFromMatrixPosition(pond.matrixWorld);
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    if (camPos.y < pp.y) return;
    const view = pp.clone().sub(camPos).reflect(n).negate().add(pp);
    const rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(camPos);
    const target = pp.clone().sub(look).reflect(n).negate().add(pp);
    const rc = this.pondCam;
    rc.position.copy(view);
    rc.up.set(0, 1, 0).applyMatrix4(rot).reflect(n);
    rc.lookAt(target);
    rc.far = camera.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(camera.projectionMatrix);
    rc.projectionMatrix.elements[8] *= -1;
    rc.projectionMatrix.elements[12] *= -1;
    this.pondMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.pondMat.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    // косая плоскость отсечения: под водой ничего не рисуем
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, pp).applyMatrix4(rc.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = rc.projectionMatrix;
    const q = new THREE.Vector4((Math.sign(clip.x) + pm.elements[8]) / pm.elements[0], (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5], -1, (1 + pm.elements[10]) / pm.elements[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1;
    pm.elements[14] = clip.w;
    rc.projectionMatrixInverse.copy(pm).invert();
    const pv = pond.visible;
    pond.visible = false;
    const sv = sky.visible;
    sky.visible = true;
    const tv = trans.map((x) => x.visible);
    trans.forEach((x) => ((x as THREE.Line).isLine || (x as THREE.Points).isPoints) && (x.visible = false));
    rc.layers.set(0);
    this.renderer.setRenderTarget(this.pondRT);
    this.renderer.clear();
    this.renderer.render(scene, rc);
    trans.forEach((x, i) => (x.visible = tv[i]));
    sky.visible = sv;
    pond.visible = pv;
  }

  /** где солнце на экране и видно ли его (для бликов) */
  private sunScreen(camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3) {
    const p = camera.position.clone().addScaledVector(sunDir, 1000).project(camera);
    if (p.z > 1 || Math.abs(p.x) > 1.2 || Math.abs(p.y) > 1.2 || sunDir.y < 0) return new THREE.Vector3(0, 0, 0);
    const fade = Math.max(0, 1 - Math.max(Math.abs(p.x), Math.abs(p.y)));
    return new THREE.Vector3(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, Math.min(1, fade * 2.5));
  }

  /** лучи: тела манекенов капсулами и дома коробками — в шейдер */
  private fillRays(scene: THREE.Scene) {
    let n = 0;
    const a = new THREE.Vector3(),
      b = new THREE.Vector3();
    scene.traverse((ob) => {
      const cap = ob.userData.cap as { a: THREE.Vector3; b: THREE.Vector3; r: number } | undefined;
      if (!cap || n >= MAX_CAPS || !ob.visible) return;
      let v = true;
      for (let p: THREE.Object3D | null = ob; p; p = p.parent) if (!p.visible) v = false;
      if (!v) return;
      a.copy(cap.a).applyMatrix4(ob.matrixWorld);
      b.copy(cap.b).applyMatrix4(ob.matrixWorld);
      this.capA[n].set(a.x, a.y, a.z, cap.r);
      this.capB[n].set(b.x, b.y, b.z, 0.55);
      n++;
    });
    this.mLight.uniforms.uCapN.value = n;
    const boxes = this.world.boxes();
    let k = 0;
    for (const bx of boxes) {
      if (k >= MAX_BOXES) break;
      this.boxMin[k].set(bx.min.x, bx.min.y, bx.min.z, bx.grey);
      this.boxMax[k].set(bx.max.x, bx.max.y, bx.max.z, bx.grey);
      k++;
    }
    this.mLight.uniforms.uBoxN.value = k;
  }
}
