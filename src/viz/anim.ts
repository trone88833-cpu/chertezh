// Кривые движения: плавный разгон и торможение, затухание ударов.
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};
export const smoother = (t: number) => {
  t = clamp01(t);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const easeInOutCubic = (t: number) => {
  t = clamp01(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInOutSine = (t: number) => -(Math.cos(Math.PI * clamp01(t)) - 1) / 2;
/** доля пути от a до b по времени t (0…1) */
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
/** затухание удара: 1 в момент at, к нулю за len секунд */
export const decay = (t: number, at: number, len: number) => (t < at ? 0 : Math.exp((-(t - at) / len) * 4) * (t - at < len * 1.5 ? 1 : 0));
