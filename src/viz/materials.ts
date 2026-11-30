// Материалы чертежа/голограммы: светящиеся контуры (толстые линии, ровные в 4K),
// полупрозрачные грани со свечением по касательной (френель), сетка-подложка.
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';

/** Все толстые линии должны знать размер холста — обновляем разом при ресайзе. */
const lineMats = new Set<LineMaterial>();
let lineRes = new THREE.Vector2(1920, 1080);
let lineScale = 1;

export function setLineResolution(w: number, h: number, pixelRatio: number) {
  lineRes = new THREE.Vector2(w * pixelRatio, h * pixelRatio);
  lineScale = pixelRatio;
  for (const m of lineMats) {
    m.resolution.copy(lineRes);
    m.linewidth = (m.userData.basePx ?? 1) * lineScale;
  }
}

export function glow(hex: string, k = 1): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(k);
}

export function lineMat(hex: string, px = 1.6, opacity = 1, k = 1.4): LineMaterial {
  const m = new LineMaterial({
    color: glow(hex, k).getHex(),
    linewidth: px * lineScale,
    transparent: true,
    opacity,
    depthWrite: false,
    worldUnits: false,
    alphaToCoverage: false,
  });
  // LineMaterial по умолчанию в sRGB-цвете без усиления — светимость даём через toneMapped=false
  m.toneMapped = false;
  m.userData.basePx = px;
  m.resolution.copy(lineRes);
  lineMats.add(m);
  return m;
}

/** Контур геометрии (рёбра с порогом угла) толстыми линиями. */
export function edgesOf(geo: THREE.BufferGeometry, mat: LineMaterial, thresholdDeg = 25): LineSegments2 {
  const eg = new THREE.EdgesGeometry(geo, thresholdDeg);
  const g = new LineSegmentsGeometry().setPositions(eg.attributes.position.array as Float32Array);
  eg.dispose();
  const l = new LineSegments2(g, mat);
  l.computeLineDistances();
  return l;
}

/** Набор отрезков [x1,y1,z1,x2,y2,z2,...] толстыми линиями. */
export function segments(pos: number[], mat: LineMaterial): LineSegments2 {
  const g = new LineSegmentsGeometry().setPositions(pos);
  return new LineSegments2(g, mat);
}

/** Ломаная по точкам. */
export function polyline(points: THREE.Vector3[], mat: LineMaterial): Line2 {
  const g = new LineGeometry();
  const arr: number[] = [];
  for (const p of points) arr.push(p.x, p.y, p.z);
  g.setPositions(arr);
  const l = new Line2(g, mat);
  l.computeLineDistances();
  return l;
}

/**
 * Полупрозрачная грань со свечением по касательной: в лоб почти прозрачна, по краю светится —
 * так объём читается как голограмма, а не как серый пластик.
 */
export function shellMat(hex: string, opts: { base?: number; rim?: number; opacity?: number; side?: THREE.Side } = {}) {
  const { base = 0.05, rim = 0.55, opacity = 1, side = THREE.FrontSide } = opts;
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(hex) },
      uBase: { value: base },
      uRim: { value: rim },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uBase; uniform float uRim; uniform float uOpacity;
      varying vec3 vN; varying vec3 vV;
      void main(){
        float f = pow(1.0 - clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.2);
        float a = (uBase + f * uRim) * uOpacity;
        gl_FragColor = vec4(uColor * (0.6 + 1.4 * f), a);
      }`,
    transparent: true,
    depthWrite: false,
    side,
    blending: THREE.NormalBlending,
  });
  m.toneMapped = false;
  return m;
}

export function setShellColor(m: THREE.ShaderMaterial, hex: string | THREE.Color) {
  (m.uniforms.uColor.value as THREE.Color).set(hex as THREE.ColorRepresentation);
}

/** Плоская заливка для «стекла» и плит: ровная, без френеля. */
export function flatMat(hex: string, opacity = 0.08) {
  const m = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  m.toneMapped = false;
  return m;
}

/** Светящаяся точка/бусина (импульс) — свечение даёт bloom. */
export function emissiveMat(hex: string, k = 3) {
  const m = new THREE.MeshBasicMaterial({ color: glow(hex, k) });
  m.toneMapped = false;
  return m;
}
