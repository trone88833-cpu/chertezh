// Уровень — то, что стоит в мире.
//   • этапы 0–1: пустой черновой уровень (серый пол в метровую клетку), на этапе 1 — стол для пинг-понга;
//   • с этапа 2: квартал — дорога, тротуары, дом, автосалон с витриной, парк со столом для пинг-понга.
// Каждый предмет уровня — «сущность»: у неё есть имя, тип и свойства для окна «Свойства».
import * as THREE from 'three';
import { RAPIER, type Physics } from '../core/physics';
import { asphalt, concrete, facade, glass, grass, prototypeFloor, std } from '../viz/materials';
import { LAYER, setLayer } from '../viz/view';
import { PingPong } from './pingpong';
import { Rng } from '../core/rng';
import { FarHouses } from './farhouses';

export type Entity = {
  name: string;
  type: string;
  obj: THREE.Object3D;
  info: () => [string, string][];
};

export type LevelKind = 'empty' | 'pingpong' | 'quarter';

/** Где стоит автосалон и его витрина (нужно миссии «Таран витрины»). */
export const SHOWROOM = { x: 14, z: -13, w: 16, d: 10, h: 6, glassZ: -8, glassW: 13, glassH: 4.2, glassY0: 0.35 };
export const HOUSE = { x: -14, z: -12.5, w: 12, d: 8, h: 7.5 };
export const PARK_TABLE = new THREE.Vector3(-6, 0, 13.5);

export class Level {
  readonly root = new THREE.Group();
  entities: Entity[] = [];
  pingpong: PingPong | null = null;
  kind: LevelKind = 'empty';
  /** тело стекла витрины (снимается, когда витрина разбита) */
  glassCollider: RAPIER.Collider | null = null;
  glassGroup: THREE.Group | null = null;
  /** где стоят деревья (на них живут птицы звукового цеха) */
  trees: THREE.Vector3[] = [];
  /** пруд в парке (этап 6: отражение 240×120 вверх ногами) */
  pond: THREE.Mesh | null = null;
  /** тоннель на дороге (этап 6: привыкание глаза) */
  tunnel: { min: THREE.Vector3; max: THREE.Vector3 } | null = null;
  farHouses: FarHouses | null = null;
  /** коробки для лучей: дома, контейнер, тоннель */
  rayBoxes: { min: THREE.Vector3; max: THREE.Vector3; grey: number }[] = [];
  /** железные контейнеры (гудят от громкого звука, этап 5) */
  containers: THREE.Vector3[] = [];
  private grid: THREE.GridHelper;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    // сетка редактора — вспомогательный слой, в кадр игры не входит
    this.grid = new THREE.GridHelper(160, 32, '#505a66', '#505a66');
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.18;
    this.grid.position.y = 0.003;
    setLayer(this.grid, LAYER.helpers);
    scene.add(this.grid);
  }

  /** Собрать уровень заново (физика уже сброшена). */
  build(kind: LevelKind, phys: Physics, seed: string) {
    // подписи живут в отдельном слое страницы — убираем их вручную, иначе остаются висеть
    this.root.traverse((o) => (o as { element?: Element }).element?.remove());
    // старый уровень освобождаем из памяти видеокарты: иначе каждая перестройка мира её съедает
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      m.geometry.dispose();
      for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as (THREE.Material & { map?: THREE.Texture | null })[]) {
        if (!mt) continue;
        mt.map?.dispose();
        mt.dispose();
      }
    });
    this.root.clear();
    this.entities = [];
    this.pingpong = null;
    this.glassCollider = null;
    this.glassGroup = null;
    this.trees = [];
    this.containers = [];
    this.pond = null;
    this.tunnel = null;
    this.farHouses = null;
    this.rayBoxes = [];
    this.kind = kind;
    this.grid.visible = kind !== 'quarter';
    // земля — неподвижное тело физики
    phys.world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.05, 100).setTranslation(0, -0.05, 0).setRestitution(0.3).setFriction(0.9));
    if (kind === 'quarter') this.buildQuarter(phys, seed);
    else {
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), prototypeFloor(160));
      floor.receiveShadow = true;
      floor.name = 'Пол';
      this.root.add(floor);
      this.entities.push({ name: 'Пол', type: 'неподвижное тело', obj: floor, info: () => [['размер', '160 × 160 м'], ['клетка', '1 м, толстые линии — 5 м']] });
      if (kind === 'pingpong') {
        this.pingpong = new PingPong(this.root, phys, new THREE.Vector3(0, 0, 0), seed);
        this.entities.push(...this.pingpong.entities);
      }
    }
  }

  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, name = '', kind = 'дом') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.userData.kind = kind;
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    if (name) m.name = name;
    this.root.add(m);
    return m;
  }

  private buildQuarter(phys: Physics, seed: string) {
    const W = phys.world;
    // трава, асфальт, тротуары, разметка
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), grass(60));
    ground.receiveShadow = true;
    ground.name = 'Земля';
    ground.userData.kind = 'земля';
    this.root.add(ground);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(140, 8).rotateX(-Math.PI / 2), asphalt(24));
    road.position.y = 0.01;
    road.receiveShadow = true;
    road.name = 'Дорога';
    road.userData.kind = 'дорога';
    this.root.add(road);
    const walk = concrete(8, '#a6a49d');
    for (const sz of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(140, 0.14, 3), walk);
      sw.position.set(0, 0.07, sz * 5.5);
      sw.receiveShadow = true;
      sw.userData.kind = 'дорога';
      this.root.add(sw);
    }
    const white = std('#e9e8e2', 0.6);
    for (let x = -68; x < 70; x += 6) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.14).rotateX(-Math.PI / 2), white);
      dash.position.set(x + 1.5, 0.015, 0);
      this.root.add(dash);
    }
    for (const sz of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.PlaneGeometry(140, 0.12).rotateX(-Math.PI / 2), white);
      edge.position.set(0, 0.015, sz * 3.8);
      this.root.add(edge);
    }
    this.entities.push({ name: 'Дорога', type: 'неподвижное тело', obj: road, info: () => [['ширина', '8 м, две полосы'], ['длина', '140 м']] });

    // дом
    const H = HOUSE;
    const houseMat = facade(H.w, H.h, '#c7bba6', '#36424e');
    const house = this.box(H.w, H.h, H.d, [std('#b8ad99', 0.85), std('#b8ad99', 0.85), std('#8f8a82', 0.9), std('#8f8a82', 0.9), houseMat, std('#b8ad99', 0.85)] as unknown as THREE.Material, H.x, H.h / 2, H.z, 'Дом');
    this.box(H.w + 0.3, 0.4, H.d + 0.3, std('#6f6a63', 0.8), H.x, H.h + 0.2, H.z);
    this.box(1.4, 2.3, 0.2, std('#4a3a2c', 0.7), H.x + 2, 1.15, H.z + H.d / 2 + 0.05);
    W.createCollider(RAPIER.ColliderDesc.cuboid(H.w / 2, H.h / 2, H.d / 2).setTranslation(H.x, H.h / 2, H.z));
    this.entities.push({ name: 'Дом', type: 'неподвижное тело', obj: house, info: () => [['размер', `${H.w} × ${H.d} м, высота ${H.h} м`]] });

    // автосалон: стены, крыша, вывеска, стеклянная витрина
    const S = SHOWROOM;
    const wallMat = std('#d9d7d2', 0.7);
    const back = this.box(S.w, S.h, 0.3, wallMat, S.x, S.h / 2, S.z - S.d / 2, 'Автосалон');
    this.box(0.3, S.h, S.d, wallMat, S.x - S.w / 2, S.h / 2, S.z);
    this.box(0.3, S.h, S.d, wallMat, S.x + S.w / 2, S.h / 2, S.z);
    this.box(S.w + 0.4, 0.4, S.d + 0.4, std('#5d6168', 0.6), S.x, S.h + 0.2, S.z);
    const sideW = (S.w - S.glassW) / 2;
    for (const sx of [-1, 1]) this.box(sideW, S.h, 0.3, wallMat, S.x + sx * (S.w / 2 - sideW / 2), S.h / 2, S.glassZ);
    this.box(S.glassW, S.h - S.glassH - S.glassY0, 0.3, wallMat, S.x, S.glassY0 + S.glassH + (S.h - S.glassH - S.glassY0) / 2, S.glassZ);
    const floorIn = new THREE.Mesh(new THREE.PlaneGeometry(S.w - 0.6, S.d - 0.6).rotateX(-Math.PI / 2), std('#d8d6d0', 0.25, 0.05));
    floorIn.position.set(S.x, 0.02, S.z);
    floorIn.receiveShadow = true;
    this.root.add(floorIn);
    // вывеска — своя надпись
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1f2a36';
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#f1efe9';
    g.font = '700 78px Inter, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('АВТОСАЛОН', 512, 68);
    const st = new THREE.CanvasTexture(c);
    st.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 1), std('#ffffff', 0.5, 0, { map: st }));
    sign.position.set(S.x, S.glassY0 + S.glassH + 0.75, S.glassZ + 0.17);
    this.root.add(sign);
    for (const [cx, cz, cw, cd] of [
      [S.x, S.z - S.d / 2, S.w, 0.3],
      [S.x - S.w / 2, S.z, 0.3, S.d],
      [S.x + S.w / 2, S.z, 0.3, S.d],
    ])
      W.createCollider(RAPIER.ColliderDesc.cuboid(cw / 2, S.h / 2, cd / 2).setTranslation(cx, S.h / 2, cz));
    for (const sx of [-1, 1]) W.createCollider(RAPIER.ColliderDesc.cuboid(sideW / 2, S.h / 2, 0.15).setTranslation(S.x + sx * (S.w / 2 - sideW / 2), S.h / 2, S.glassZ));
    // витрина: стекло целое; при разрушении его заменяет заранее записанная анимация осколков
    this.glassGroup = new THREE.Group();
    this.glassGroup.name = 'Витрина';
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(S.glassW, S.glassH), glass('#9fb6c4', 0.28));
    pane.position.set(S.x, S.glassY0 + S.glassH / 2, S.glassZ + 0.05);
    this.glassGroup.add(pane);
    const frame = std('#3a3f46', 0.4, 0.7);
    for (let i = 0; i <= 3; i++) {
      const mx = this.box(0.08, S.glassH, 0.12, frame, S.x - S.glassW / 2 + (S.glassW * i) / 3, S.glassY0 + S.glassH / 2, S.glassZ + 0.05);
      this.glassGroup.add(mx);
    }
    this.root.add(this.glassGroup);
    this.glassCollider = W.createCollider(RAPIER.ColliderDesc.cuboid(S.glassW / 2, S.glassH / 2, 0.05).setTranslation(S.x, S.glassY0 + S.glassH / 2, S.glassZ));
    this.entities.push({ name: 'Автосалон', type: 'неподвижное тело', obj: back, info: () => [['размер', `${S.w} × ${S.d} м`], ['витрина', `${S.glassW} × ${S.glassH} м, стекло`]] });
    this.entities.push({ name: 'Витрина', type: 'разрушаемое стекло', obj: this.glassGroup, info: () => [['состояние', this.glassCollider ? 'целая' : 'разбита']] });

    // водосточная труба на углу дома (у неё журчит вода — линия звуковой зоны)
    const pipeMat = std('#6d7278', 0.45, 0.6);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, H.h - 0.3, 12), pipeMat);
    pipe.position.set(H.x - H.w / 2 + 0.45, H.h / 2 + 0.15, H.z + H.d / 2 + 0.25);
    pipe.castShadow = true;
    this.root.add(pipe);
    const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.4, 12), pipeMat);
    elbow.rotation.x = Math.PI / 2;
    elbow.position.set(pipe.position.x, 0.35, pipe.position.z + 0.18);
    this.root.add(elbow);
    this.entities.push({ name: 'Водосточная труба', type: 'звуковая зона: линия', obj: pipe, info: () => [['высота', `${H.h} м`], ['звук', 'вода — из ближайшей к слушателю точки']] });
    // железный контейнер у дороги — отзывается гулом на громкий звук
    const cMat = std('#3f6b4a', 0.55, 0.5);
    const cont = new THREE.Group();
    cont.userData.kind = 'железо';
    const body = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.4), cMat);
    body.position.y = 1.3;
    body.castShadow = body.receiveShadow = true;
    cont.add(body);
    for (let i = -2.7; i <= 2.71; i += 0.45) {
      for (const sz of [-1, 1]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.5, 0.06), cMat);
        rib.position.set(i, 1.3, sz * 1.23);
        cont.add(rib);
      }
    }
    cont.position.set(25, 0, 9.8);
    this.root.add(cont);
    W.createCollider(RAPIER.ColliderDesc.cuboid(3, 1.3, 1.2).setTranslation(25, 1.3, 9.8));
    this.containers.push(new THREE.Vector3(25, 1.3, 9.8));
    this.entities.push({ name: 'Контейнер', type: 'железо, отзывается на звук', obj: cont, info: () => [['размер', '6 × 2,4 × 2,6 м'], ['звук', 'гудит от громкого звука рядом']] });

    // парк: стол для пинг-понга и деревья
    this.pingpong = new PingPong(this.root, phys, PARK_TABLE, seed);
    this.entities.push(...this.pingpong.entities);
    const trunk = std('#5b4632', 0.9);
    const leaves = std('#3f6a32', 0.85);
    for (const [tx, tz] of [
      [-16, 12],
      [3, 15],
      [-24, 16],
      [8, 11],
      [22, 13],
    ]) {
      this.box(0.3, 2.6, 0.3, trunk, tx, 1.3, tz, '', 'дерево');
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7, 1), leaves);
      crown.position.set(tx, 3.6, tz);
      crown.castShadow = true;
      crown.userData.kind = 'дерево';
      this.root.add(crown);
      this.trees.push(new THREE.Vector3(tx, 0, tz));
    }
    // дальние деревья: ряд за парком и ряд за домами (одной командой рисования на ряд)
    const rng = new Rng('деревья квартала');
    const far: THREE.Vector3[] = [];
    for (let x = -60; x <= 60; x += 9) far.push(new THREE.Vector3(x + rng.range(-2, 2), 0, 24 + rng.range(-2, 3)));
    for (let x = -58; x <= 58; x += 11) far.push(new THREE.Vector3(x + rng.range(-2, 2), 0, -26 + rng.range(-3, 2)));
    const trunks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 2.6, 0.3), trunk, far.length);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 1), leaves, far.length);
    const mm = new THREE.Matrix4();
    far.forEach((p, i) => {
      const s = rng.range(0.85, 1.25);
      mm.makeScale(1, s, 1).setPosition(p.x, 1.3 * s, p.z);
      trunks.setMatrixAt(i, mm);
      mm.makeScale(s, s, s).setPosition(p.x, 2.6 * s + 1.0 * s, p.z);
      crowns.setMatrixAt(i, mm);
      this.trees.push(p);
    });
    trunks.castShadow = crowns.castShadow = true;
    crowns.receiveShadow = true;
    this.root.add(trunks, crowns);
    trunks.userData.kind = crowns.userData.kind = 'дерево';

    // пруд в парке — у него отражение квартала маленькой перевёрнутой картинкой (этап 6)
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), std('#2b4a57', 0.08, 0));
    pond.scale.set(4.2, 1, 2.8);
    pond.position.set(-15, 0.03, 21.5);
    pond.receiveShadow = true;
    pond.userData.kind = 'вода';
    pond.name = 'Пруд';
    this.root.add(pond);
    const rim = new THREE.Mesh(new THREE.RingGeometry(1, 1.08, 48).rotateX(-Math.PI / 2), std('#8f8a7e', 0.9));
    rim.scale.set(4.2, 1, 2.8);
    rim.position.set(-15, 0.04, 21.5);
    rim.userData.kind = 'земля';
    this.root.add(rim);
    this.pond = pond;
    this.entities.push({ name: 'Пруд', type: 'вода: отражение 240×120', obj: pond, info: () => [['отражение', '240 × 120 точек, вверх ногами'], ['размер', '8,4 × 5,6 м']] });

    // тоннель на дороге — из темноты на свет глаз привыкает быстрее, чем со света в темноту
    const tMat = concrete(6, '#8d8b85');
    const T = { x0: 34, x1: 58, h: 5.2 };
    const tl = T.x1 - T.x0;
    const tx = (T.x0 + T.x1) / 2;
    this.box(tl, T.h, 0.6, tMat, tx, T.h / 2, -4.9, 'Тоннель');
    this.box(tl, T.h, 0.6, tMat, tx, T.h / 2, 4.9);
    const roof = this.box(tl, 0.7, 10.4, tMat, tx, T.h + 0.35, 0);
    for (const sz of [-1, 1]) W.createCollider(RAPIER.ColliderDesc.cuboid(tl / 2, T.h / 2, 0.3).setTranslation(tx, T.h / 2, sz * 4.9));
    this.tunnel = { min: new THREE.Vector3(T.x0 + 0.2, -1, -4.65), max: new THREE.Vector3(T.x1 - 0.2, T.h + 0.05, 4.65) };
    this.entities.push({ name: 'Тоннель', type: 'бетон', obj: roof, info: () => [['длина', `${tl} м`], ['внутри', 'свет неба почти не попадает']] });

    // дальние дома: кольцо вокруг квартала, у каждого простая и подробная версия
    this.farHouses = new FarHouses(this.root);
    this.rayBoxes = [
      { min: new THREE.Vector3(H.x - H.w / 2, 0, H.z - H.d / 2), max: new THREE.Vector3(H.x + H.w / 2, H.h, H.z + H.d / 2), grey: 0.62 },
      { min: new THREE.Vector3(S.x - S.w / 2, 0, S.z - S.d / 2), max: new THREE.Vector3(S.x + S.w / 2, S.h, S.glassZ - 0.2), grey: 0.75 },
      { min: new THREE.Vector3(22, 0, 8.6), max: new THREE.Vector3(28, 2.6, 11), grey: 0.2 },
      { min: new THREE.Vector3(T.x0, 0, -5.2), max: new THREE.Vector3(T.x1, T.h, -4.6), grey: 0.5 },
      { min: new THREE.Vector3(T.x0, 0, 4.6), max: new THREE.Vector3(T.x1, T.h, 5.2), grey: 0.5 },
      { min: new THREE.Vector3(T.x0, T.h, -5.2), max: new THREE.Vector3(T.x1, T.h + 0.7, 5.2), grey: 0.5 },
      ...this.farHouses.boxes(),
    ];
  }
}
