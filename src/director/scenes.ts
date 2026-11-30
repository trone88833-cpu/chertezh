// Сцены для съёмки. Каждая — дубль, который повторяется до кадра.
// Время в секундах от начала дубля. Камеры — именные точки из camera.ts или облёты.
import * as THREE from 'three';
import { CAM_POINTS } from './camera';
import type { SceneDef } from './director';
import type { App } from '../app';

const P = CAM_POINTS;
const tableCenter = new THREE.Vector3(-17, 1.25, -13);

export const SCENES: SceneDef[] = [
  {
    id: 's0-empty',
    title: 'Этап 0 · Пустой движок',
    stage: 0,
    duration: 18,
    world: 'empty',
    cues: [
      { t: 0, run: (a) => a.rig.cut({ pos: [0, 52, 92], look: [0, 0, -4], fov: 40 }) },
      { t: 0.01, run: (a) => a.rig.goTo(P.wide, 6) },
      { t: 6.5, run: (a) => a.rig.goTo(P.exec, 4) },
      { t: 11.5, run: (a) => a.rig.goTo(P.execTop, 3) },
      { t: 15, run: (a) => a.rig.goTo(P.wide, 3) },
    ],
  },
  {
    id: 's0-build-exec',
    title: 'Этап 0 · Постройка: исполнитель',
    stage: 0,
    duration: 12,
    world: 'empty',
    setup: (a) => a.hideForBuild(['exec', 'render']),
    cues: [
      { t: 0, run: (a) => a.rig.cut(P.exec) },
      { t: 0.6, run: (a) => a.buildOnCamera('exec', 2.6) },
      { t: 3.6, run: (a) => a.buildOnCamera('render', 2.2) },
      { t: 4.2, run: (a) => a.rig.goTo(P.wide, 5) },
    ],
  },
  {
    id: 's0-one-tick',
    title: 'Этап 0 · Один такт по шагам',
    stage: 0,
    duration: 14,
    world: 'empty',
    cues: [
      { t: 0, run: (a) => a.rig.cut(P.exec) },
      { t: 0.1, run: (a) => a.setTempo('explain') },
      { t: 2, run: (a) => a.rig.goTo({ pos: [-9, 17, 33], look: [-8, 1, 7], fov: 44 }, 4) },
      { t: 13, run: (a) => a.setTempo('real') },
    ],
  },
  {
    id: 's1-pingpong',
    title: 'Этап 1 · Пинг-понг',
    stage: 1,
    duration: 24,
    world: 'pingpong',
    cues: [
      { t: 0, run: (a) => a.rig.cut(P.tableLow) },
      { t: 0.01, run: (a) => a.rig.orbitAround(tableCenter, { radius: 5.4, height: 0.9, a0: 0.35, a1: 1.45, dur: 9, fov: 38, lookY: 1.15 }) },
      { t: 9, run: (a) => a.rig.goTo(P.tableTop, 3.5) },
      { t: 13.5, run: (a) => a.rig.goTo(P.tableBoard, 4) },
      { t: 19, run: (a) => a.rig.goTo(P.wide, 4) },
    ],
  },
  {
    id: 's1-build-physics',
    title: 'Этап 1 · Постройка: физика',
    stage: 1,
    duration: 14,
    world: 'pingpong',
    setup: (a) => {
      a.hideForBuild(['physics']);
      a.holdBall(true);
    },
    cues: [
      { t: 0, run: (a) => a.rig.cut(P.tableBoard) },
      { t: 0.8, run: (a) => a.buildOnCamera('physics', 2.6) },
      { t: 3.6, run: (a) => a.holdBall(false) },
      { t: 4.5, run: (a) => a.rig.goTo(P.table, 4) },
      { t: 9.5, run: (a) => a.rig.orbitAround(tableCenter, { radius: 5.6, height: 1.6, a0: 0.15, a1: 0.85, dur: 4.5, fov: 40, lookY: 1.1 }) },
    ],
  },
];

export function sceneById(id: string) {
  return SCENES.find((s) => s.id === id) ?? null;
}

export type { App };
