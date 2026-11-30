// Звуки квартала: где звукорежиссёр расставил постоянные звуки. Около тысячи заявок:
// сверчки в траве, листва и птицы на деревьях, кондиционеры на домах и в салоне, гул соседних
// кварталов и дальний поток машин за краем карты.
import * as THREE from 'three';
import { Rng } from '../core/rng';
import { LIGHT } from '../config';
import { HOUSE, SHOWROOM, PARK_TABLE, type Level } from '../world/level';
import type { SoundSystem } from './mixer';

export const CRICKETS = LIGHT ? 300 : 860;

export function placeQuarterSounds(S: SoundSystem, level: Level, seed: string) {
  const rng = new Rng(seed + ':расстановка звуков');
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const H = HOUSE,
    R = SHOWROOM;
  const inside = (x: number, z: number, b: { x: number; z: number; w: number; d: number }, pad = 0.6) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad;
  // стены: звук за домом тише
  S.blockers = [
    { min: V(H.x - H.w / 2, 0, H.z - H.d / 2), max: V(H.x + H.w / 2, H.h, H.z + H.d / 2) },
    { min: V(R.x - R.w / 2, 0, R.z - R.d / 2), max: V(R.x + R.w / 2, R.h, R.z + R.d / 2) },
  ];
  S.showroom = { min: V(R.x - R.w / 2, 0, R.z - R.d / 2), max: V(R.x + R.w / 2, R.h, R.glassZ) };
  // деревья: листва и птицы
  for (const t of level.trees) {
    S.addLoop('листва', V(t.x, 3.4, t.z));
    for (let k = 0; k < 5; k++) S.addBird(V(t.x + rng.range(-1.6, 1.6), rng.range(2.6, 4.9), t.z + rng.range(-1.6, 1.6)));
  }
  // сверчки — в траве, не на дороге, не в домах и не под столом
  for (let n = 0, guard = 0; n < CRICKETS && guard < 20000; guard++) {
    const x = rng.range(-72, 72),
      z = rng.range(-46, 46);
    if (Math.abs(z) < 7.4) continue;
    if (inside(x, z, H) || inside(x, z, R)) continue;
    if (Math.abs(x - PARK_TABLE.x) < 2.6 && Math.abs(z - PARK_TABLE.z) < 1.6) continue;
    S.addLoop('сверчок', V(x, 0.04, z));
    n++;
  }
  // кондиционеры: на крыше и стенах дома, на крыше салона и один внутри салона
  for (const [dx, dz] of [
    [-4, -2],
    [3, 1.5],
    [-1, 2.5],
    [4.5, -2.5],
  ])
    S.addLoop('кондиционер', V(H.x + dx, H.h + 0.5, H.z + dz));
  for (const sx of [-1, 1]) for (const y of [2.4, 4.8]) S.addLoop('кондиционер', V(H.x + sx * (H.w / 2 + 0.2), y, H.z - 1));
  for (const dx of [-5, -1, 3, 6]) S.addLoop('кондиционер', V(R.x + dx, R.h + 0.5, R.z - 2));
  S.addLoop('кондиционер', V(R.x, 3.6, R.z - 3), 'автосалон', 'кондиционер в салоне');
  // соседние кварталы: кондиционеры за краем квартала
  for (let i = 0; i < 34; i++) {
    const a = rng.range(0, Math.PI * 2),
      r = rng.range(58, 95);
    S.addLoop('кондиционер', V(Math.cos(a) * r, rng.range(5, 22), Math.sin(a) * r), 'улица', 'кондиционер соседнего дома');
  }
  // дальний поток машин: по концам улицы и за кварталом
  for (let i = 0; i < 16; i++) {
    const end = i < 8;
    const x = end ? (i % 2 ? 1 : -1) * rng.range(85, 130) : rng.range(-110, 110);
    const z = end ? rng.range(-8, 8) : (i % 2 ? 1 : -1) * rng.range(90, 130);
    S.addLoop('поток', V(x, 1, z));
  }
}
