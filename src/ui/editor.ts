// Окно редактора: верхняя строка (этап, время, сцена, камера), слева «Мир» и «Скрипт», в центре
// окно мира, справа «Свойства» и «Таблицы», снизу «Системы», «Профайлер», «Загрузка и память», «Консоль».
import { ENGINE_NAME, ENGINE_NAME_NOTE, MAX_BUILT_STAGE, STAGES } from '../config';
import { button, h, select } from './dom';

export type DockTab = 'script' | 'tables' | 'systems' | 'profiler' | 'frame' | 'limit' | 'streaming' | 'sound' | 'console';
const TAB_RU: Record<DockTab, string> = { script: 'Скрипт', tables: 'Таблицы', systems: 'Системы', profiler: 'Профайлер', frame: 'Кадр', limit: 'Предел', streaming: 'Загрузка и память', sound: 'Звук', console: 'Консоль' };
/** на телефоне боковых колонок нет: «Скрипт» и «Таблицы» переезжают во вкладки снизу */
const PHONE = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 820px)').matches;

export class EditorShell {
  readonly root: HTMLElement;
  readonly viewport: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly vpInfo: HTMLElement;
  readonly vpTools: HTMLElement;
  readonly left: { world: HTMLElement; script: HTMLElement; scriptPanel: HTMLElement };
  readonly right: { props: HTMLElement; tables: HTMLElement; tablesPanel: HTMLElement };
  readonly dock: Record<DockTab, HTMLElement>;
  readonly tb: {
    stages: HTMLButtonElement[];
    stageTitle: HTMLElement;
    play: HTMLButtonElement;
    step: HTMLButtonElement;
    speed: HTMLSelectElement;
    tempo: HTMLSelectElement;
    scene: HTMLSelectElement;
    take: HTMLButtonElement;
    cam: HTMLSelectElement;
    clean: HTMLButtonElement;
  };
  private tabBtns = new Map<DockTab, HTMLButtonElement>();
  tab: DockTab = 'systems';
  onTab: ((t: DockTab) => void) | null = null;

  constructor(mount: HTMLElement) {
    this.root = h('div', 'editor');
    mount.appendChild(this.root);

    // ── верхняя строка
    const top = h('div', 'toolbar');
    const brand = h('div', 'brand', `<b>${ENGINE_NAME}</b><span>${ENGINE_NAME_NOTE}</span>`);
    const stagesBox = h('div', 'grp stages');
    stagesBox.appendChild(h('span', 'lbl', 'Этап'));
    const stages = STAGES.map((s) => {
      const b = button(String(s.n), s.title + (s.n > MAX_BUILT_STAGE ? ' — ещё не построен' : ''), 'st');
      if (s.n > MAX_BUILT_STAGE) b.classList.add('locked');
      stagesBox.appendChild(b);
      return b;
    });
    const stageTitle = h('span', 'stage-title');
    stagesBox.appendChild(stageTitle);
    const timeBox = h('div', 'grp');
    const play = button('❚❚', 'Пауза / продолжить (пробел)', 'btn icon');
    const step = button('▸|', 'Шаг на один кадр (→)', 'btn icon');
    const speed = select([
      ['1', '1×'],
      ['0.5', '½×'],
      ['0.25', '¼×'],
      ['0.125', '⅛×'],
    ]);
    speed.title = 'Скорость времени';
    const tempo = select([
      ['real', 'в реальном времени'],
      ['commands', 'приказы по шагам'],
      ['explain', 'такт по шагам'],
    ]);
    tempo.title = 'Как идёт время: по шагам движок останавливается внутри такта и показывает, что делает';
    timeBox.append(play, step, speed, tempo);
    const sceneBox = h('div', 'grp');
    const scene = select([['', 'Сцена…']]);
    const take = button('▶ Дубль', 'Сыграть сцену с начала', 'btn accent');
    sceneBox.append(scene, take);
    const camBox = h('div', 'grp');
    const cam = select([['', 'Камера…']]);
    const clean = button('Чистый вид', 'Только окно мира, без панелей (H)', 'btn');
    camBox.append(cam, clean);
    top.append(brand, stagesBox, timeBox, sceneBox, camBox);
    this.root.appendChild(top);

    // ── левая колонка
    const leftCol = h('div', 'col left');
    const pWorld = panel('Мир', 'Список предметов уровня');
    const pScript = panel('Скрипт', 'Миссия из кубиков-приказов');
    leftCol.append(pWorld.el, pScript.el);
    this.root.appendChild(leftCol);

    // ── окно мира
    const vp = h('div', 'viewport');
    const canvas = h('canvas', 'gl');
    vp.appendChild(canvas);
    const vpInfo = h('div', 'vp-info');
    const vpTools = h('div', 'vp-tools');
    vp.append(vpInfo, vpTools);
    this.root.appendChild(vp);

    // ── правая колонка
    const rightCol = h('div', 'col right');
    const pProps = panel('Свойства', 'Выбранный предмет');
    const pTables = panel('Таблицы', 'Данные игры — их можно менять');
    rightCol.append(pProps.el, pTables.el);
    this.root.appendChild(rightCol);

    // ── нижняя панель
    const dock = h('div', 'dock');
    const tabs = h('div', 'tabs');
    const body = h('div', 'dock-body');
    const pages = {} as Record<DockTab, HTMLElement>;
    for (const t of Object.keys(TAB_RU) as DockTab[]) {
      const b = button(TAB_RU[t], '', 'tab');
      if ((t === 'script' || t === 'tables') && !PHONE) b.style.display = 'none';
      b.onclick = () => this.setTab(t);
      tabs.appendChild(b);
      this.tabBtns.set(t, b);
      const page = h('div', 'page');
      page.dataset.tab = t;
      body.appendChild(page);
      pages[t] = page;
    }
    const spacer = h('div', 'spacer');
    const maxBtn = button('⤢', 'Развернуть панель на весь экран (двойной щелчок по вкладке)', 'btn icon');
    maxBtn.onclick = () => this.root.classList.toggle('dock-max');
    tabs.append(spacer, maxBtn);
    tabs.ondblclick = () => this.root.classList.toggle('dock-max');
    dock.append(tabs, body);
    this.root.appendChild(dock);

    const back = button('интерфейс', 'Вернуть панели (H)', 'unclean');
    back.onclick = () => this.setClean(false);
    this.root.appendChild(back);

    this.viewport = vp;
    this.canvas = canvas;
    this.vpInfo = vpInfo;
    this.vpTools = vpTools;
    this.left = { world: pWorld.body, script: pScript.body, scriptPanel: pScript.el };
    this.right = { props: pProps.body, tables: pTables.body, tablesPanel: pTables.el };
    this.dock = pages;
    this.tb = { stages, stageTitle, play, step, speed, tempo, scene, take, cam, clean };
    if (PHONE) {
      pages.script.appendChild(pScript.body);
      pages.tables.appendChild(pTables.body);
      pScript.body.classList.add('phone-page');
      pTables.body.classList.add('phone-page');
    }
    this.setTab('systems');
  }

  setTab(t: DockTab) {
    this.tab = t;
    for (const [k, b] of this.tabBtns) b.classList.toggle('on', k === t);
    for (const [k, p] of Object.entries(this.dock)) p.classList.toggle('on', k === t);
    this.onTab?.(t);
  }

  setClean(on: boolean) {
    this.root.classList.toggle('clean', on);
  }
  get clean() {
    return this.root.classList.contains('clean');
  }
  setDockMax(on: boolean) {
    this.root.classList.toggle('dock-max', on);
  }
}

function panel(title: string, hint: string) {
  const el = h('section', 'panel');
  const head = h('header', '', `<span>${title}</span>`);
  head.title = hint;
  const body = h('div', 'body');
  el.append(head, body);
  return { el, body };
}
