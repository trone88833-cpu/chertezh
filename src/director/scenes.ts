// Сцены (дубли) для съёмки и проверки. Каждая повторяется до кадра.
// Время в секундах от начала дубля. Камеры — именные точки из camera.ts или облёты.
import * as THREE from 'three';
import { CAM_POINTS } from './camera';
import type { SceneDef } from './director';
import { PRESETS } from '../core/commands';

const P = CAM_POINTS;
const preset = (n: string) => PRESETS.find((p) => p.name === n)!;
const tableCenter = new THREE.Vector3(0, 1.0, 0);

export const SCENES: SceneDef[] = [
  {
    id: 's0-empty',
    title: 'Этап 0 · Пустой движок',
    stage: 0,
    duration: 12,
    world: 'empty',
    cues: [
      { t: 0, run: (a) => (a.shell.setTab('systems'), a.rig.cut({ pos: [14, 9, 16], look: [0, 0.5, 0], fov: 45 })) },
      { t: 0.01, run: (a) => a.rig.goTo(P.overview, 8) },
    ],
  },
  {
    id: 's0-build-exec',
    title: 'Этап 0 · Постройка: исполнитель',
    stage: 0,
    duration: 8,
    world: 'empty',
    setup: (a) => (a.shell.setTab('systems'), a.shell.setDockMax(true), a.hideForBuild(['exec', 'render'])),
    cues: [
      { t: 0.6, run: (a) => a.buildOnCamera('exec', 2.2) },
      { t: 3.2, run: (a) => a.buildOnCamera('render', 2.0) },
      { t: 7.9, run: (a) => a.shell.setDockMax(false) },
    ],
  },
  {
    id: 's0-one-tick',
    title: 'Этап 0 · Один такт по шагам',
    stage: 0,
    duration: 10,
    world: 'empty',
    setup: (a) => (a.shell.setTab('systems'), a.shell.setDockMax(true)),
    cues: [
      { t: 0.1, run: (a) => a.setTempo('explain') },
      { t: 9.8, run: (a) => (a.setTempo('real'), a.shell.setDockMax(false)) },
    ],
  },
  {
    id: 's1-pingpong',
    title: 'Этап 1 · Пинг-понг',
    stage: 1,
    duration: 20,
    world: 'pingpong',
    cues: [
      { t: 0, run: (a) => a.rig.orbitAround(tableCenter, { radius: 5.0, height: 0.55, a0: 0.15, a1: 0.95, dur: 9, fov: 38, lookY: 1.0 }) },
      { t: 9, run: (a) => a.rig.goTo(P.tableTop, 3.5) },
      { t: 14, run: (a) => a.rig.goTo(P.tableFar, 4) },
    ],
  },
  {
    id: 's1-build-physics',
    title: 'Этап 1 · Постройка: физика',
    stage: 1,
    duration: 10,
    world: 'pingpong',
    setup: (a) => (a.shell.setTab('systems'), a.hideForBuild(['physics']), a.holdBall(true), a.rig.cut(P.table)),
    cues: [
      { t: 0.8, run: (a) => a.buildOnCamera('physics', 2.4) },
      { t: 3.4, run: (a) => a.holdBall(false) },
    ],
  },
  {
    id: 's2-spawn',
    title: 'Этап 2 · Путь приказа «поставь машину»',
    stage: 2,
    duration: 16,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('systems'), a.rig.cut(P.house)),
    cues: [{ t: 0.8, run: (a) => a.runScript(PRESETS[0].name, PRESETS[0].cubes) }],
  },
  {
    id: 's2-weight',
    title: 'Этап 2 · Проверка веса',
    stage: 2,
    duration: 16,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('console'), a.setTempo('real'), a.rig.cut(P.street)),
    cues: [{ t: 0.5, run: (a) => a.runScript(PRESETS[1].name, PRESETS[1].cubes) }],
  },
  {
    id: 's3-mission',
    title: 'Этап 3 · «Таран витрины» из 9 кубиков',
    stage: 3,
    duration: 60,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('systems'), a.rig.cut(P.house)),
    cues: [
      { t: 0.8, run: (a) => a.runScript(PRESETS[2].name, PRESETS[2].cubes) },
      {
        t: 1,
        when: (a) => a.runner.active?.cube.cmd === 'drive_window',
        run: (a) => {
          const car = a.findCar('седан');
          if (car) a.rig.followTarget(() => car.root.position.clone(), new THREE.Vector3(-7, 4.2, 8), 48, 0.35);
        },
      },
      { t: 1, when: (a) => a.runner.active?.cube.cmd === 'play_destruction', run: (a) => a.rig.goTo(P.showroom, 1.2) },
    ],
  },
  {
    id: 's4-street',
    title: 'Этап 4 · Квартал на слух: очередь заявок',
    stage: 4,
    duration: 30,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.setSoundLayer(true), a.rig.cut(P.park)),
    cues: [
      {
        t: 2,
        run: (a) => {
          const w = a.walker;
          if (w) a.rig.followTarget(() => w.man.position.clone().add(new THREE.Vector3(0, 1.2, 0)), new THREE.Vector3(3.5, 2.2, 5.5), 50, 0.3);
        },
      },
    ],
  },
  {
    id: 's4-sign',
    title: 'Этап 4 · Вывеска звучит сама',
    stage: 4,
    duration: 20,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('вывеска'), a.rig.cut(P.sign)),
    cues: [],
  },
  {
    id: 's4-engine',
    title: 'Этап 4 · Мотор из зёрен',
    stage: 4,
    duration: 26,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('мотор'), a.rig.cut(P.engine)),
    cues: [
      { t: 0.6, run: (a) => a.runScript(PRESETS[3].name, PRESETS[3].cubes) },
      {
        t: 1,
        when: (a) => a.runner.active?.cube.cmd === 'drive_to',
        run: (a) => {
          const car = a.findCar('седан');
          if (car) a.rig.followTarget(() => car.root.position.clone(), new THREE.Vector3(-6, 3.2, 7), 46, 0.35);
        },
      },
    ],
  },
  {
    id: 's4-mission',
    title: 'Этап 4 · «Таран витрины» со звуком',
    stage: 4,
    duration: 60,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('systems'), a.rig.cut(P.house)),
    cues: [
      { t: 0.8, run: (a) => a.runScript(PRESETS[2].name, PRESETS[2].cubes) },
      {
        t: 1,
        when: (a) => a.runner.active?.cube.cmd === 'drive_window',
        run: (a) => {
          const car = a.findCar('седан');
          if (car) a.rig.followTarget(() => car.root.position.clone(), new THREE.Vector3(-7, 4.2, 8), 48, 0.35);
        },
      },
      { t: 1, when: (a) => a.runner.active?.cube.cmd === 'play_destruction', run: (a) => a.rig.goTo(P.showroom, 1.2) },
    ],
  },
  {
    id: 's5-zones',
    title: 'Этап 5 · Звуковые зоны',
    stage: 5,
    duration: 24,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('зоны'), a.setSoundLayer(true), a.rig.cut(P.yards)),
    cues: [
      { t: 3, run: (a) => a.rig.goTo(P.street, 7) },
      { t: 13, run: (a) => a.rig.goTo(P.park, 7) },
    ],
  },
  {
    id: 's5-dog',
    title: 'Этап 5 · Собака в таблице мира',
    stage: 5,
    duration: 24,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('зоны'), a.showTable('мир'), a.setSoundLayer(true), a.rig.cut(P.yards)),
    cues: [{ t: 11, run: (a) => a.addLife('собаки') }],
  },
  {
    id: 's5-clap',
    title: 'Этап 5 · Хлопок: мир отвечает',
    stage: 5,
    duration: 16,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('зоны'), a.setSoundLayer(true), a.rig.cut(P.container)),
    cues: [{ t: 5, run: (a) => a.runScript(preset('Хлопок').name, preset('Хлопок').cubes) }],
  },
  {
    id: 's5-radio',
    title: 'Этап 5 · Музыка из дорожек → радио под разговор',
    stage: 5,
    duration: 58,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('музыка'), a.rig.cut(P.engine)),
    cues: [
      { t: 0.6, run: (a) => a.runScript(preset('Звонок').name, preset('Звонок').cubes) },
      {
        t: 1,
        when: (a) => a.runner.active?.cube.cmd === 'drive_to',
        run: (a) => {
          const car = a.findCar('седан');
          if (car) a.rig.followTarget(() => car.root.position.clone(), new THREE.Vector3(-6, 3.2, 7), 46, 0.35);
        },
      },
    ],
  },
  {
    id: 's5-night',
    title: 'Этап 5 · Ночь и дождь',
    stage: 5,
    duration: 24,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('sound'), a.selectSoundProgram('зоны'), a.showTable('мир'), a.rig.cut(P.park)),
    cues: [
      { t: 6, run: (a) => a.setWeather('ночь', 'нет') },
      { t: 14, run: (a) => a.setWeather('ночь', 'да') },
    ],
  },
  {
    id: 's6-layers',
    title: 'Этап 6 · Кадр по слоям',
    stage: 6,
    duration: 14,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({}, 0), a.rig.cut(P.engine)),
    cues: [
      { t: 2, run: (a) => a.frameOpts({}, 1) },
      { t: 4, run: (a) => a.frameOpts({}, 2) },
      { t: 6, run: (a) => a.frameOpts({}, 3) },
      { t: 8, run: (a) => a.frameOpts({}, 4) },
      { t: 10, run: (a) => a.frameOpts({}, 0) },
    ],
  },
  {
    id: 's6-reflect',
    title: 'Этап 6 · Отражения 6 сторон без людей',
    stage: 6,
    duration: 12,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({ rays: false }, 0), a.rig.cut(P.hood)),
    cues: [{ t: 6, run: (a) => a.frameOpts({}, 5) }],
  },
  {
    id: 's6-pond',
    title: 'Этап 6 · Пруд: 240×120 вверх ногами',
    stage: 6,
    duration: 10,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({}, 0), a.rig.cut(P.pond)),
    cues: [{ t: 5, run: (a) => a.frameOpts({}, 6) }],
  },
  {
    id: 's6-checker',
    title: 'Этап 6 · Шахматка дальних домов',
    stage: 6,
    duration: 22,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({ slowLod: true, heal: false }, 0), a.rig.cut(P.road0)),
    cues: [
      { t: 0.5, run: (a) => a.rig.goTo(P.road1, 16) },
      { t: 12, run: (a) => a.frameOpts({ heal: true }) },
    ],
  },
  {
    id: 's6-tunnel',
    title: 'Этап 6 · Тоннель: глаз привыкает',
    stage: 6,
    duration: 26,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({ adapt: true, slowLod: false, heal: true }, 0), a.rig.cut(P.engine)),
    cues: [
      { t: 0.5, run: (a) => a.runScript('Через тоннель', [{ cmd: 'seat_peds', args: { за_руль: 'водитель', назад: 'напарник', машина: 'седан' } }, { cmd: 'drive_to', args: { машина: 'седан', место: 'за тоннелем' } }]) },
      {
        t: 1,
        when: (a) => a.runner.active?.cube.cmd === 'drive_to',
        run: (a) => {
          const car = a.findCar('седан');
          if (car) a.rig.followTarget(() => car.root.position.clone().add(new THREE.Vector3(0, 0.8, 0)), new THREE.Vector3(-6.5, 2.2, 0.6), 50, 0.25);
        },
      },
    ],
  },
  {
    id: 's6-tone',
    title: 'Этап 6 · Формула цвета Хейбла: вкл/выкл',
    stage: 6,
    duration: 12,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({ tone: 0 }, 0), a.rig.cut(P.showroom)),
    cues: [
      { t: 4, run: (a) => a.frameOpts({ tone: 2 }) },
      { t: 8, run: (a) => a.frameOpts({ tone: 0 }) },
    ],
  },
  {
    id: 's6-rays',
    title: 'Этап 6 · Отражения лучами, как в новых играх',
    stage: 6,
    duration: 12,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('frame'), a.frameOpts({ rays: false }, 0), a.raysSetup(), a.rig.cut(P.door)),
    cues: [{ t: 5, run: (a) => a.frameOpts({ rays: true }) }],
  },
  {
    id: 's7-push',
    title: 'Этап 7 · Толчок: кукла и мышцы',
    stage: 7,
    duration: 12,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('systems'), a.view.setLayer('helpers', true), a.rig.cut(P.dummies)),
    cues: [{ t: 1, run: (a) => a.runScript(preset('Толчок').name, preset('Толчок').cubes) }],
  },
  {
    id: 's7-retarget',
    title: 'Этап 7 · Одна запись — два тела, подгонка',
    stage: 7,
    duration: 16,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('console'), a.view.setLayer('helpers', true), a.rig.cut(P.retarget)),
    cues: [
      { t: 0.5, run: (a) => a.runScript(preset('Подгонка').name, preset('Подгонка').cubes) },
      { t: 3.0, run: (a) => a.rig.goTo(P.retargetShort, 0.8) },
      { t: 4.4, run: (a) => a.rig.goTo(P.retargetTall, 0.8) },
      { t: 6.0, run: (a) => a.rig.goTo(P.retarget, 0.8) },
      { t: 9.2, run: (a) => a.rig.goTo(P.retargetShort, 0.8) },
      { t: 10.8, run: (a) => a.rig.goTo(P.retargetTall, 0.8) },
    ],
  },
  {
    id: 's8-crowd',
    title: 'Этап 8 · Предел: людей больше, пока кадр помещается',
    stage: 8,
    duration: 90,
    world: 'quarter',
    setup: (a) => (a.shell.setTab('limit'), a.rig.cut({ pos: [-6, 26, 30], look: [-4, 0, 2], fov: 50 })),
    cues: [{ t: 0.5, run: (a) => a.runScript(preset('Толпа').name, preset('Толпа').cubes) }],
  },
];

export function sceneById(id: string) {
  return SCENES.find((s) => s.id === id) ?? null;
}
