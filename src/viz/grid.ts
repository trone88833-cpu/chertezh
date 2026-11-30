// Сетка-подложка чертежа: тонкие линии через 1 м, главные через 5 м, к краям растворяется.
import * as THREE from 'three';
import { PAL } from '../config';

export function makeGrid(size = 400, opts: { minor?: number; major?: number; fade?: number; y?: number; strength?: number } = {}) {
  const { minor = 1, major = 5, fade = 120, y = 0, strength = 1 } = opts;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMinor: { value: minor },
      uMajor: { value: major },
      uFade: { value: fade },
      uCMinor: { value: new THREE.Color(PAL.gridMinor) },
      uCMajor: { value: new THREE.Color(PAL.gridMajor) },
      uStrength: { value: strength },
      uCenter: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      uniform float uMinor, uMajor, uFade, uStrength; uniform vec3 uCMinor, uCMajor; uniform vec2 uCenter;
      varying vec3 vW;
      // линия сетки; когда линии сливаются вдали или под острым углом — гасим, а не заливаем пол
      float gridLine(vec2 p, float step, float width){
        vec2 g = abs(fract(p/step - 0.5) - 0.5) * step;
        vec2 fw = max(fwidth(p), vec2(1e-5));
        vec2 l = 1.0 - smoothstep(vec2(0.0), fw*width, g);
        vec2 dens = fw / step;
        l *= 1.0 - smoothstep(vec2(0.16), vec2(0.5), dens);
        return max(l.x, l.y);
      }
      void main(){
        vec2 p = vW.xz;
        float mn = gridLine(p, uMinor, 1.0);
        float mj = gridLine(p, uMajor, 1.6);
        float d = length(p - uCenter);
        float f = 1.0 - smoothstep(uFade*0.35, uFade, d);
        vec3 c = mix(uCMinor*mn, uCMajor*1.6, mj);
        float a = max(mn*0.55, mj) * f * uStrength;
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
  mesh.position.y = y;
  mesh.renderOrder = -10;
  return mesh;
}
