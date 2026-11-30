// Шейдеры кадра по слоям (этап 6). Порядок — по открытому разбору кадра большой игры (docs/карта/кадр.md):
// слои (цвет, нормали, пометки, глубина) → тени → свет и туман → небо куполом → прозрачное →
// привыкание глаза → формула цвета (Хейбл, Uncharted 2) → блики и линза → сглаживание FXAA.

/** общий вершинный шейдер полноэкранного прохода */
export const FULL_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// ───────── слои (G-буфер) ─────────
export const GB_VERT = /* glsl */ `
out vec3 vNormalW;
out vec3 vPosW;
out vec2 vUv;
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = m * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(m) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const GB_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uRough;
uniform float uMetal;
uniform float uTag;
uniform float uFlags;
uniform float uChecker;
uniform float uEmissive;
uniform float uAlphaTest;
in vec3 vNormalW;
in vec3 vPosW;
in vec2 vUv;
layout(location = 0) out vec4 gAlbedo;
layout(location = 1) out vec4 gNormal;
layout(location = 2) out vec4 gTag;
void main() {
  float flags = uFlags;
  if (uChecker > 0.5) {
    // шахматка: при смене подробности дома рисуется через точку, второй вариант — в соседние точки
    float c = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
    if ((uChecker < 1.5 && c > 0.5) || (uChecker > 1.5 && c < 0.5)) discard;
    flags += 4.0;
  }
  vec3 col = uColor;
  if (uHasMap > 0.5) {
    vec4 t = texture(uMap, vUv);
    if (t.a < uAlphaTest) discard;
    col *= t.rgb;
  }
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  gAlbedo = vec4(col, 1.0);
  gNormal = vec4(n * 0.5 + 0.5, uRough);
  gTag = vec4(uTag / 255.0, uMetal, flags / 255.0, uEmissive);
}`;

// ───────── свет, отражения, лучи, пруд, туман ─────────
export const MAX_CAPS = 128;
export const MAX_BOXES = 48;

export const LIGHT_FRAG = /* glsl */ `
#define MAX_CAPS ${MAX_CAPS}
#define MAX_BOXES ${MAX_BOXES}
uniform sampler2D tAlbedo;
uniform sampler2D tNormal;
uniform sampler2D tTag;
uniform sampler2D tDepth;
uniform sampler2D tShadow;
uniform samplerCube tEnv;
uniform sampler2D tPond;
uniform sampler2D tPrevRefl;
uniform sampler2D tSky;
uniform mat4 uInvProj;
uniform mat4 uInvView;
uniform mat4 uShadowMat;
uniform mat4 uPondMat;
uniform vec3 uCam;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform float uEnvIntensity;
uniform float uShadowOn;
uniform float uShadowTexel;
uniform float uEnvOn;
uniform float uPondOn;
uniform float uFogOn;
uniform float uFogDensity;
uniform vec3 uFogColor;
uniform float uRays;
uniform float uFrame;
uniform int uCapN;
uniform vec4 uCapA[MAX_CAPS];
uniform vec4 uCapB[MAX_CAPS];
uniform int uBoxN;
uniform vec4 uBoxMin[MAX_BOXES];
uniform vec4 uBoxMax[MAX_BOXES];
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oRefl;

vec3 worldPos(vec2 uv, float d) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 v = uInvProj * ndc;
  v /= v.w;
  return (uInvView * v).xyz;
}

float shadowAt(vec3 wp, vec3 n) {
  vec4 s = uShadowMat * vec4(wp + n * 0.06, 1.0);
  vec3 p = s.xyz / s.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float sum = 0.0;
  for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++) {
      float d = texture(tShadow, p.xy + vec2(float(i), float(j)) * uShadowTexel).r;
      sum += (p.z - 0.0006 > d) ? 0.0 : 1.0;
    }
  return sum / 9.0;
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uFrame * 0.618) * 43758.5453); }

// ── лучи: пересечение с капсулами (манекены), коробками (дома) и землёй
float hitCapsule(vec3 ro, vec3 rd, vec3 pa, vec3 pb, float r) {
  vec3 ba = pb - pa; vec3 oa = ro - pa;
  float baba = dot(ba, ba), bard = dot(ba, rd), baoa = dot(ba, oa), rdoa = dot(rd, oa), oaoa = dot(oa, oa);
  float a = baba - bard * bard, b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - r * r * baba;
  float h = b * b - a * c;
  if (h >= 0.0 && a > 1e-6) {
    float t = (-b - sqrt(h)) / a;
    float y = baoa + t * bard;
    if (y > 0.0 && y < baba && t > 0.0) return t;
    vec3 oc = (y <= 0.0) ? oa : ro - pb;
    b = dot(rd, oc); c = dot(oc, oc) - r * r; h = b * b - c;
    if (h > 0.0) { t = -b - sqrt(h); if (t > 0.0) return t; }
  } else if (baba < 1e-6) {
    vec3 oc = ro - pa; float bb = dot(rd, oc); float cc = dot(oc, oc) - r * r; float hh = bb * bb - cc;
    if (hh > 0.0) { float t = -bb - sqrt(hh); if (t > 0.0) return t; }
  }
  return -1.0;
}
float hitBox(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax, out vec3 nrm) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  float tn = max(max(tmin.x, tmin.y), tmin.z), tf = min(min(tmax.x, tmax.y), tmax.z);
  if (tn > tf || tf < 0.0 || tn < 0.0) return -1.0;
  nrm = -sign(rd) * step(tmin.yzx, tmin.xyz) * step(tmin.zxy, tmin.xyz);
  return tn;
}
vec3 traceRay(vec3 ro, vec3 rd) {
  float best = 1e9; vec3 col = vec3(0.0); vec3 nrm = vec3(0.0, 1.0, 0.0); bool hit = false;
  for (int i = 0; i < MAX_CAPS; i++) {
    if (i >= uCapN) break;
    float t = hitCapsule(ro, rd, uCapA[i].xyz, uCapB[i].xyz, uCapA[i].w);
    if (t > 0.0 && t < best) {
      best = t; hit = true;
      vec3 p = ro + rd * t; vec3 ba = uCapB[i].xyz - uCapA[i].xyz;
      float k = clamp(dot(p - uCapA[i].xyz, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
      nrm = normalize(p - (uCapA[i].xyz + ba * k));
      col = vec3(uCapB[i].w);
    }
  }
  for (int i = 0; i < MAX_BOXES; i++) {
    if (i >= uBoxN) break;
    vec3 bn;
    float t = hitBox(ro, rd, uBoxMin[i].xyz, uBoxMax[i].xyz, bn);
    if (t > 0.0 && t < best) { best = t; hit = true; nrm = bn; col = vec3(uBoxMin[i].w, uBoxMax[i].w, uBoxMax[i].w * 0.9); }
  }
  if (rd.y < -1e-4) {
    float t = -ro.y / rd.y;
    if (t > 0.0 && t < best) { best = t; hit = true; nrm = vec3(0.0, 1.0, 0.0); vec3 p = ro + rd * t; col = abs(p.z) < 4.0 ? vec3(0.05) : abs(p.z) < 7.0 ? vec3(0.32) : vec3(0.09, 0.16, 0.05); }
  }
  if (!hit) return texture(tEnv, vec3(-rd.x, rd.y, rd.z)).rgb * uEnvIntensity;
  float nl = max(dot(nrm, uSunDir), 0.0);
  return col / 3.14159 * (uSunColor * nl + mix(uHemiGround, uHemiSky, nrm.y * 0.5 + 0.5));
}

void main() {
  vec4 alb = texture(tAlbedo, vUv);
  if (alb.a < 0.5) {
    // здесь ничего нет — видно небо (оно нарисовано отдельно, одной командой)
    oColor = texture(tSky, vUv);
    oRefl = vec4(0.0);
    return;
  }
  float d = texture(tDepth, vUv).r;
  vec3 wp = worldPos(vUv, d);
  vec4 nr = texture(tNormal, vUv);
  vec3 n = normalize(nr.xyz * 2.0 - 1.0);
  float rough = nr.w;
  vec4 tg = texture(tTag, vUv);
  float metal = tg.g;
  int flags = int(tg.b * 255.0 + 0.5);
  vec3 V = normalize(uCam - wp);
  float NL = max(dot(n, uSunDir), 0.0);
  float sh = uShadowOn > 0.5 ? shadowAt(wp, n) : 1.0;
  vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);
  // рассеянный свет неба — из того же снимка 6 сторон, сильно размытого
  vec3 envDiff = uEnvOn > 0.5 ? textureLod(tEnv, vec3(-n.x, n.y, n.z), 6.0).rgb * uEnvIntensity : vec3(0.0);
  if (all(greaterThan(wp, uTunMin)) && all(lessThan(wp, uTunMax))) envDiff *= 0.08;
  vec3 diffuse = alb.rgb * (1.0 - metal) * ((uSunColor * NL * sh + hemi) / 3.14159 + envDiff);
  vec3 H = normalize(uSunDir + V);
  float shin = mix(512.0, 6.0, rough);
  float spec = pow(max(dot(n, H), 0.0), shin) * (shin + 8.0) / 25.0;
  vec3 F0 = mix(vec3(0.04), alb.rgb, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 col = diffuse + uSunColor * spec * F * sh * 0.25;
  vec3 refl = vec3(0.0);
  bool shiny = (flags & 1) != 0 || rough < 0.5;
  if (shiny) {
    vec3 R = reflect(-V, n);
    // отражения: снимок квартала в 6 сторон без людей и машин
    refl = uEnvOn > 0.5 ? textureLod(tEnv, vec3(-R.x, R.y, R.z), rough * 5.0).rgb * uEnvIntensity : hemi;
    bool coat = (flags & 8) != 0;
    if (coat) refl = uEnvOn > 0.5 ? textureLod(tEnv, vec3(-R.x, R.y, R.z), 0.6).rgb * uEnvIntensity : hemi;
    if (uRays > 0.5 && (flags & 1) != 0) {
      // режим новых игр: луч из этой точки — во что упрётся, даже за кадром; шум гасим прошлыми кадрами
      vec2 j = vec2(hash(vUv * 917.0), hash(vUv * 413.0 + 3.1)) - 0.5;
      vec3 rd = normalize(R + vec3(j.x, j.y * 0.5, j.y) * ((coat ? 0.06 : rough) * 0.35 + 0.02));
      vec3 cur = traceRay(wp + n * 0.03, rd);
      vec3 prev = texture(tPrevRefl, vUv).rgb;
      refl = mix(prev, cur, prev == vec3(0.0) ? 1.0 : 0.18);
    }
    if (coat) {
      // лак: отражает почти как зеркало, сильнее под острым углом
      float Fc = 0.16 + 0.84 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
      col = col * (1.0 - Fc) + refl * Fc * 1.7;
    } else col += refl * F * (1.0 - rough * 0.85);
  }
  if ((flags & 2) != 0 && uPondOn > 0.5) {
    // пруд: маленькая картинка 240×120, снятая вверх ногами
    vec4 c = uPondMat * vec4(wp, 1.0);
    vec2 puv = c.xy / c.w;
    puv += vec2(sin(wp.x * 7.0 + uFrame * 0.05), cos(wp.z * 6.0 + uFrame * 0.04)) * 0.004;
    col = mix(col, texture(tPond, puv).rgb, 0.85);
  }
  col += alb.rgb * tg.a * 4.0;
  if (uFogOn > 0.5) {
    float dist = length(wp - uCam);
    float f = 1.0 - exp(-dist * uFogDensity);
    col = mix(col, uFogColor, clamp(f, 0.0, 1.0));
  }
  oColor = vec4(col, 1.0);
  oRefl = vec4(refl, 1.0);
}`;

/** перенос глубины слоёв в цель света — чтобы прозрачное рисовалось с правильным перекрытием */
export const DEPTH_COPY_FRAG = /* glsl */ `
uniform sampler2D tDepth;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oRefl;
void main() {
  float d = texture(tDepth, vUv).r;
  if (d >= 1.0) discard;
  gl_FragDepth = d;
  oColor = vec4(0.0);
  oRefl = vec4(0.0);
}`;

/** залечивание шахматки: точка перехода усредняется с соседями */
export const HEAL_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tTag;
uniform vec2 uTexel;
uniform float uOn;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  vec4 c = texture(tColor, vUv);
  int flags = int(texture(tTag, vUv).b * 255.0 + 0.5);
  if (uOn > 0.5 && (flags & 4) != 0) {
    vec4 s = texture(tColor, vUv + vec2(uTexel.x, 0.0)) + texture(tColor, vUv - vec2(uTexel.x, 0.0)) + texture(tColor, vUv + vec2(0.0, uTexel.y)) + texture(tColor, vUv - vec2(0.0, uTexel.y));
    c = mix(c, s * 0.25, 0.5);
  }
  oColor = c;
}`;

// ───────── привыкание глаза ─────────
/** средняя яркость: сначала логарифм яркости в маленькую картинку */
export const LUM_FRAG = /* glsl */ `
uniform sampler2D tColor;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  vec3 c = texture(tColor, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  oColor = vec4(log(max(l, 1e-4)), 0.0, 0.0, 1.0);
}`;
export const DOWN_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 uTexel;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  float s = 0.0;
  for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) s += texture(tColor, vUv + (vec2(float(i), float(j)) - 1.5) * uTexel).r;
  oColor = vec4(s / 16.0, 0.0, 0.0, 1.0);
}`;
/** глаз привыкает: к свету быстро, к темноте медленно */
export const ADAPT_FRAG = /* glsl */ `
uniform sampler2D tCur;
uniform sampler2D tPrev;
uniform float uDt;
uniform float uReset;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  float cur = exp(texture(tCur, vec2(0.5)).r);
  float prev = texture(tPrev, vec2(0.5)).r;
  if (uReset > 0.5 || prev <= 0.0) { oColor = vec4(cur, 0.0, 0.0, 1.0); return; }
  float speed = cur > prev ? 3.0 : 0.7;
  oColor = vec4(prev + (cur - prev) * (1.0 - exp(-uDt * speed)), 0.0, 0.0, 1.0);
}`;

// ───────── формула цвета, блики, линза, вид слоёв ─────────
export const FINAL_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tAlbedo;
uniform sampler2D tNormal;
uniform sampler2D tTag;
uniform sampler2D tDepth;
uniform sampler2D tAdapt;
uniform sampler2D tPond;
uniform samplerCube tEnv;
uniform float uExposure;
uniform float uRefLum;
uniform float uAdaptOn;
uniform int uTone;
uniform float uFlareOn;
uniform vec3 uSunScreen;
uniform float uAspect;
uniform float uCAOn;
uniform int uView;
uniform float uNear;
uniform float uFar;
uniform vec3 uTagColors[12];
in vec2 vUv;
layout(location = 0) out vec4 oColor;

vec3 hable(vec3 x) {
  float A = 0.15, B = 0.50, C = 0.10, D = 0.20, E = 0.02, F = 0.30;
  return ((x * (A * x + C * B) + D * E) / (x * (A * x + B) + D * F)) - E / F;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

vec3 flare(vec2 uv) {
  if (uSunScreen.z <= 0.0) return vec3(0.0);
  vec2 sp = uSunScreen.xy;
  vec2 d = uv - sp; d.x *= uAspect;
  float r = length(d);
  // 12 лучей звезды вокруг солнца
  float ang = atan(d.y, d.x);
  float rays = pow(abs(cos(ang * 6.0)), 60.0) * exp(-r * 5.0) * 1.6;
  vec3 c = vec3(1.0, 0.9, 0.75) * (rays + exp(-r * 22.0) * 2.0);
  // отражения в линзе — кружки на линии солнце → центр
  vec2 axis = vec2(0.5) - sp;
  for (int i = 1; i <= 8; i++) {
    float k = float(i) * 0.32 - 0.2;
    vec2 g = sp + axis * k * 2.0;
    vec2 dg = uv - g; dg.x *= uAspect;
    float size = 0.02 + 0.018 * mod(float(i) * 3.7, 4.0);
    float m = smoothstep(size, size * 0.7, length(dg)) * 0.12;
    c += m * mix(vec3(0.4, 0.7, 1.0), vec3(1.0, 0.6, 0.3), fract(float(i) * 0.37));
  }
  return c * uSunScreen.z;
}

vec3 unfoldCube(vec2 uv) {
  // раскладка крестом: 4 стороны в ряд и верх/низ
  vec2 g = uv * vec2(4.0, 3.0);
  vec2 cell = floor(g); vec2 f = fract(g) * 2.0 - 1.0;
  vec3 dir;
  if (cell.y == 1.0) {
    if (cell.x == 0.0) dir = vec3(-1.0, f.y, f.x);
    else if (cell.x == 1.0) dir = vec3(f.x, f.y, 1.0);
    else if (cell.x == 2.0) dir = vec3(1.0, f.y, -f.x);
    else dir = vec3(-f.x, f.y, -1.0);
  } else if (cell.x == 1.0 && cell.y == 2.0) dir = vec3(f.x, 1.0, -f.y);
  else if (cell.x == 1.0 && cell.y == 0.0) dir = vec3(f.x, -1.0, f.y);
  else return vec3(0.06);
  return texture(tEnv, vec3(-dir.x, dir.y, dir.z)).rgb;
}

void main() {
  vec3 c;
  float exposure = uExposure;
  if (uAdaptOn > 0.5) {
    float lum = texture(tAdapt, vec2(0.5)).r;
    // глаз: при обычном дне как без привыкания, в темноте — ярче, на ярком свету — темнее
    exposure = uExposure * clamp(pow(uRefLum / max(lum, 0.0005), 0.8), 0.2, 12.0);
  }
  if (uView == 0 || uView == 5 || uView == 6) {
    vec2 uv = vUv;
    vec3 hdr;
    if (uCAOn > 0.5) {
      // линза: по краям красный и синий чуть расходятся
      vec2 off = (uv - 0.5) * 0.004 * length(uv - 0.5) * 2.0;
      hdr = vec3(texture(tColor, uv + off).r, texture(tColor, uv).g, texture(tColor, uv - off).b);
    } else hdr = texture(tColor, uv).rgb;
    if (uFlareOn > 0.5) hdr += flare(uv) * 6.0;
    if (uView == 5) hdr = unfoldCube(uv) * 1.0;
    if (uView == 6) hdr = texture(tPond, vec2(uv.x, uv.y)).rgb;
    vec3 x = hdr * exposure;
    if (uTone == 0) c = hable(x * 2.0) / hable(vec3(11.2));
    else if (uTone == 1) c = aces(x);
    else c = clamp(x, 0.0, 1.0);
    if (uCAOn > 0.5) c *= 1.0 - 0.22 * pow(length(uv - 0.5) * 1.35, 2.5);
    c = toSRGB(c);
  } else if (uView == 1) {
    c = toSRGB(texture(tAlbedo, vUv).rgb);
  } else if (uView == 2) {
    vec4 a = texture(tAlbedo, vUv);
    c = a.a > 0.5 ? texture(tNormal, vUv).rgb : vec3(0.0);
  } else if (uView == 3) {
    float d = texture(tDepth, vUv).r;
    float z = (2.0 * uNear * uFar) / (uFar + uNear - (d * 2.0 - 1.0) * (uFar - uNear));
    c = vec3(1.0 - clamp(log(z) / log(400.0), 0.0, 1.0));
  } else {
    vec4 a = texture(tAlbedo, vUv);
    int id = a.a > 0.5 ? int(texture(tTag, vUv).r * 255.0 + 0.5) : 0;
    c = uTagColors[clamp(id, 0, 11)];
    int flags = int(texture(tTag, vUv).b * 255.0 + 0.5);
    if ((flags & 4) != 0) c = mix(c, vec3(1.0, 0.2, 0.9), 0.5);
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  oColor = vec4(c, l);
}`;

/** FXAA (упрощённый вариант Тимоти Лоттеса, открытый) */
export const FXAA_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 uTexel;
uniform float uOn;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  vec4 c = texture(tColor, vUv);
  if (uOn < 0.5) { oColor = vec4(c.rgb, 1.0); return; }
  float lM = c.a;
  float lNW = texture(tColor, vUv + vec2(-1.0, -1.0) * uTexel).a;
  float lNE = texture(tColor, vUv + vec2(1.0, -1.0) * uTexel).a;
  float lSW = texture(tColor, vUv + vec2(-1.0, 1.0) * uTexel).a;
  float lSE = texture(tColor, vUv + vec2(1.0, 1.0) * uTexel).a;
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir * rcp, -8.0, 8.0) * uTexel;
  vec3 a = 0.5 * (texture(tColor, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(tColor, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture(tColor, vUv + dir * -0.5).rgb + texture(tColor, vUv + dir * 0.5).rgb);
  float lB = dot(b, vec3(0.299, 0.587, 0.114));
  oColor = vec4((lB < lMin || lB > lMax) ? a : b, 1.0);
}`;
