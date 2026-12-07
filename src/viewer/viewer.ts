// Слой для зрителя (Telegram и телефон). Редактор остаётся как есть — он нужен для видео, — а человек по
// умолчанию попадает сюда: четыре двери, история «Первая неделя на студии», все тикеты, мастерская.
// Мир — тот же движок: окно мира, одно окно изнанки, о котором говорит тикет, и чат студии.
import './viewer.css';
import creditsMd from '../../CREDITS.md?raw';
import { Vector3 as THREE_V } from 'three';
import type { App } from '../app';
import { COMMANDS, PRESETS } from '../core/commands';
import { CAM_POINTS } from '../director/camera';
import { ENGINE_NAME, FRAME_BUDGET_MS, LIGHT, PHASE_COLORS } from '../config';
import type { Phase } from '../core/engine';
import { DAYS, DAY_END, FOLLOW_OFFSET, GAME, NUDGES, OPENING, PEOPLE, STUDIO, TICKETS, nameNumber, type Ctx, type Msg, type Ticket } from './story';

const NUDGE_AFTER_MS = 30000;
import { MAX_CUBES, decodeMission, encodeMission, type MissionCube } from './missionlink';
import { GITHUB_LINK, appLink, backButton, haptic, initTelegram, loadProgress, saveProgress, share, startParam, userName } from './tg';
import { communityMissions } from './community';

type Progress = { v: 1; started: boolean; ticket: string; done: string[]; phone?: number; released?: boolean; name?: string };
type Mode = 'home' | 'story' | 'phone' | 'tickets' | 'release' | 'credits' | 'workshop' | 'editor';

const COUNTED = TICKETS.filter((t) => t.counted);
/** что проверяем: сенсорный экран — телефон, иначе компьютер (так же решается лёгкий режим) */
const DEVICE = LIGHT ? 'телефон' : 'компьютер';
const PHASE_RU: Record<Phase, string> = { scripts: 'скрипты', loader: 'загрузчик', physics: 'физика', anim: 'анимация', sound: 'звук', render: 'кадр' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}
function btn(label: string, cls = 'vw-btn', fn?: () => void) {
  const b = el('button', cls, label);
  if (fn)
    b.onclick = () => {
      haptic('light'); // в Telegram — лёгкий отклик пальцу; в браузере ничего
      fn();
    };
  return b;
}
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export class Viewer {
  private p: Progress = { v: 1, started: false, ticket: TICKETS[0].id, done: [] };
  private mode: Mode = 'home';
  private name = '';
  private screen: HTMLElement | null = null;
  private panel: HTMLElement | null = null;
  private top: HTMLElement | null = null;
  private dockHead: HTMLElement | null = null;
  private float: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private card: HTMLElement | null = null;
  private ticket: Ticket | null = null;
  private ctx: Ctx | null = null;
  private completed = false;
  private queue: { m: Msg; after?: () => void; g: number }[] = [];
  private typing = false;
  private gen = 0;
  private limit: { onDone: (n: number, phase: string, ms: number) => void; started: number } | null = null;
  private phoneUi: { count: HTMLElement; bar: HTMLElement; line: HTMLElement; box: HTMLElement; final?: { n: number; total: number; ms: Record<Phase, number>; over: number } } | null = null;
  private followed = '';
  private uiTick = 0;
  /** когда в чате или на экране что-то было в последний раз — для подсказок коллег */
  private beatAt = 0;
  private nudged = 0;

  constructor(private a: App) {
    a.frameHooks.push((dt) => this.frame(dt));
    a.engine.on((ev) => {
      if (ev.type === 'custom' && this.ctx) this.ctx.ev.push({ name: ev.name, data: ev.data });
    });
    // звук: браузер разрешает его только после касания — первое касание включает колонки
    window.addEventListener(
      'pointerdown',
      () => {
        this.beatAt = performance.now();
        if (!this.a.out && this.mode !== 'editor') this.a.toggleAudio();
      },
      { capture: true },
    );
  }

  async start() {
    await initTelegram();
    const saved = await loadProgress<Progress>();
    if (saved && saved.v === 1) this.p = { ...this.p, ...saved };
    this.name = userName() || this.p.name || '';
    const code = startParam();
    const m = code ? decodeMission(code) : null;
    if (m) return this.workshop(m);
    this.home();
    // ссылку на миссию обрезал мессенджер или её испортили — честно говорим, а не молчим
    if (code && !m) this.screen?.prepend(el('div', 'vw-note vw-warn', 'Миссию из ссылки прочитать не удалось: ссылка обрезана или испорчена. Попроси прислать её ещё раз.'));
  }

  private save() {
    saveProgress(this.p);
  }

  // ───────── раскладки ─────────
  private clearScreen() {
    this.screen?.remove();
    this.screen = null;
    this.float?.remove();
    this.float = null;
  }
  private leaveLayout() {
    const ed = this.a.shell.root;
    ed.classList.remove('viewer', 'vw-arrange');
    this.panel?.remove();
    this.top?.remove();
    this.dockHead?.remove();
    this.panel = this.top = this.dockHead = null;
    this.list = this.card = null;
    this.ticket = null;
    this.ctx = null;
    this.limit = null;
    this.phoneUi = null;
    this.gen++;
    this.queue = [];
    this.a.resize();
  }
  /** мир + одно окно изнанки + панель справа (на телефоне — снизу) */
  private enterLayout(title: string) {
    this.leaveLayout();
    const ed = this.a.shell.root;
    ed.classList.add('viewer');
    this.a.shell.setClean(false);
    this.a.shell.setDockMax(false);
    this.panel = el('div', 'vw-panel');
    ed.appendChild(this.panel);
    this.top = el('div', 'vw-top');
    this.top.append(
      btn('←', 'vw-icon', () => this.home()),
      el('div', 'vw-top-title', esc(title)),
      btn(this.a.out && !this.a.out.muted ? '🔊' : '🔈', 'vw-icon vw-snd', () => {
        this.a.toggleAudio();
        this.refreshSound();
      }),
    );
    this.a.shell.viewport.appendChild(this.top);
    const dock = ed.querySelector('.dock') as HTMLElement;
    this.dockHead = el('div', 'vw-dockhead');
    dock.prepend(this.dockHead);
    backButton(() => this.home());
    requestAnimationFrame(() => this.a.resize());
  }
  private refreshSound() {
    const b = this.top?.querySelector('.vw-snd');
    if (b) b.textContent = this.a.out && !this.a.out.muted ? '🔊' : '🔈';
  }
  private setDock(tab: Parameters<App['shell']['setTab']>[0], note = '') {
    this.a.shell.setTab(tab);
    if (this.dockHead) this.dockHead.innerHTML = note ? `<b>Смотри сюда:</b> ${esc(note)}` : '';
    this.dockHead?.parentElement?.classList.toggle('vw-hl', !!note);
  }
  private overlay(cls = '') {
    this.clearScreen();
    this.screen = el('div', 'vw-screen ' + cls);
    document.body.appendChild(this.screen);
    return this.screen;
  }
  private worldFor(stage: number) {
    const a = this.a;
    if (a.engine.stage !== stage || a.level.kind !== a.defaultLevel(stage)) a.load(stage, a.defaultLevel(stage), 'live');
  }

  // ───────── первый экран: четыре двери ─────────
  home() {
    this.mode = 'home';
    this.leaveLayout();
    backButton(null);
    this.worldFor(5);
    this.a.setSoundLayer(false);
    this.a.shell.setClean(true);
    this.a.rig.orbitAround(new THREE_V(0, 0, 2), { radius: 34, height: 15, a0: 0.4, a1: 0.4 + Math.PI * 2, dur: 160, fov: 46, lookY: 1 });
    const s = this.overlay('vw-home');
    const done = this.p.done.filter((d) => COUNTED.some((t) => t.id === d)).length;
    const cur = TICKETS.find((t) => t.id === this.p.ticket) ?? TICKETS[0];
    s.innerHTML = `
      <div class="vw-brand"><b>${ENGINE_NAME}</b><span>движок из видео — изнутри</span></div>
      <div class="vw-lead">Свой игровой движок, устроенный как у больших игр. Здесь видно всё, что обычно спрятано.</div>`;
    const doors = el('div', 'vw-doors');
    const door = (n: string, title: string, sub: string, state: string, fn: () => void, main = false) => {
      const d = el('button', 'vw-door' + (main ? ' main' : ''));
      d.innerHTML = `<span class="n">${n}</span><span class="t">${esc(title)}</span><span class="s">${esc(sub)}</span>${state ? `<span class="st">${esc(state)}</span>` : ''}`;
      d.onclick = fn;
      doors.appendChild(d);
    };
    door('1', `Сколько людей потянет мой ${DEVICE}?`, 'Полминуты: в квартал заходят люди, пока кадр помещается', this.p.phone !== undefined ? `твой результат: ${this.p.phone} человек` : '', () => this.phoneTest(), true);
    door('2', 'Первая неделя на студии', 'Нашей студии нужен свой движок. Пять дней, коллеги, тикеты', this.p.released ? 'игра выпущена' : this.p.started ? `день ${cur.day} из 5` : 'начать', () => this.story());
    door('3', 'Все тикеты', 'Задания, которые проверяет сам движок', `${done} из ${COUNTED.length}`, () => this.tickets());
    door('4', 'Мастерская', 'Свои кубики-приказы, таблицы и миссия по ссылке', '', () => this.workshop(null));
    const cm = communityMissions().filter((m) => !m.errors.length);
    if (cm.length) door('5', 'Миссии от зрителей', 'Миссии текстом из папки missions/ на GitHub — прислать свою может любой', `${cm.length} ${cm.length === 1 ? 'миссия' : cm.length < 5 ? 'миссии' : 'миссий'}`, () => this.community());
    s.appendChild(doors);
    const foot = el('div', 'vw-foot');
    foot.append(btn('Открыть редактор (как в видео)', 'vw-btn ghost', () => this.editor()), btn('Авторы музыки и звуков', 'vw-link', () => this.credits()));
    // ссылка на исходники появится, когда у репозитория будет адрес (GITHUB_LINK в src/viewer/tg.ts)
    if (GITHUB_LINK) {
      const gh = el('a', 'vw-link', 'Исходники — на GitHub') as HTMLAnchorElement;
      gh.href = GITHUB_LINK;
      gh.target = '_blank';
      gh.rel = 'noopener';
      foot.appendChild(gh);
    }
    s.appendChild(foot);
    if (LIGHT) s.appendChild(el('div', 'vw-note', 'Лёгкий режим для телефона: кадр одним проходом. Отражения лучами и кадр по слоям — на компьютере.'));
  }

  // ───────── история ─────────
  story() {
    this.mode = 'story';
    this.clearScreen();
    const t = TICKETS.find((x) => x.id === this.p.ticket) ?? TICKETS[0];
    this.enterLayout(`Студия «${STUDIO}» · день ${t.day}`);
    this.buildChat();
    if (!this.p.started) {
      this.worldFor(1);
      this.a.rig.cut(CAM_POINTS.table);
      this.setDock('systems', '');
      this.dayHeader(1);
      this.say(OPENING, () => {
        this.cardButtons([['Разобраться', () => ((this.p.started = true), this.save(), this.openTicket(TICKETS[0]))]]);
      });
      return;
    }
    if (this.p.released && t.id === 'release') return this.release();
    this.openTicket(t, true);
  }

  private buildChat() {
    if (!this.panel) return;
    this.panel.innerHTML = '';
    const head = el('div', 'vw-chathead');
    const done = this.p.done.filter((d) => COUNTED.some((t) => t.id === d)).length;
    head.innerHTML = `<b>Чат студии «${STUDIO}»</b><span>${done} из ${COUNTED.length} тикетов</span>`;
    head.appendChild(btn('Все тикеты', 'vw-link', () => this.tickets()));
    this.list = el('div', 'vw-msgs');
    this.card = el('div', 'vw-card');
    this.panel.append(head, this.list, this.card);
  }

  private dayHeader(day: number) {
    const d = DAYS[day - 1];
    this.list?.appendChild(el('div', 'vw-day', `День ${day} · ${esc(d.title)}`));
  }

  private bubble(m: Msg) {
    const P = PEOPLE[m.who];
    const b = el('div', 'vw-msg');
    b.innerHTML = `<div class="av" style="background:${P.color}">${P.name[0]}</div><div class="bd"><div class="nm" style="color:${P.color}">${esc(P.name)} <span>${esc(P.role)}</span></div><div class="tx">${esc(m.text)}</div></div>`;
    this.list?.appendChild(b);
    this.beatAt = performance.now();
    this.scroll();
  }
  private scroll() {
    const list = this.list;
    if (!list) return;
    this.fitChat();
    list.scrollTop = list.scrollHeight;
    // карточка могла поменять высоту — ещё раз после раскладки, чтобы последнее сообщение было внизу целиком
    requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
  }
  /** телефон: чат не ниже последнего сообщения коллеги (до 45 % панели), карточка тикета берёт остальное */
  private fitChat() {
    const list = this.list,
      panel = this.panel;
    if (!list || !panel) return;
    const ms = list.querySelectorAll('.vw-msg');
    const last = ms[ms.length - 1] as HTMLElement | undefined;
    const want = last ? last.offsetHeight + 34 : 92;
    list.style.setProperty('--vw-last', Math.round(Math.min(panel.clientHeight * 0.45, Math.max(92, want))) + 'px');
  }

  /** сообщения коллег по одному, с «печатает…» — чтобы чат жил */
  private say(msgs: Msg[], after?: () => void) {
    msgs.forEach((m, i) => this.queue.push({ m, after: i === msgs.length - 1 ? after : undefined, g: this.gen }));
    if (!msgs.length && after) after();
    if (!this.typing) this.pump();
  }
  private pump() {
    const g = this.gen;
    // сообщения от прошлого экрана выбрасываем
    while (this.queue.length && this.queue[0].g !== g) this.queue.shift();
    const q = this.queue.shift();
    if (!q) {
      this.typing = false;
      return;
    }
    this.typing = true;
    const ty = el('div', 'vw-typing', `${esc(PEOPLE[q.m.who].name)} печатает…`);
    this.list?.appendChild(ty);
    this.scroll();
    const delay = Math.min(1700, 450 + q.m.text.length * 11);
    setTimeout(() => {
      ty.remove();
      if (g !== this.gen) {
        this.typing = false;
        this.pump();
        return;
      }
      this.bubble(q.m);
      q.after?.();
      this.pump();
    }, delay);
  }

  private cardButtons(bs: [string, () => void][]) {
    if (!this.card) return;
    this.a.shell.root.classList.remove('vw-arrange');
    this.card.innerHTML = '';
    const row = el('div', 'vw-row');
    for (const [l, f] of bs) row.appendChild(btn(l, 'vw-btn main', f));
    this.card.appendChild(row);
    this.scroll();
  }

  private openTicket(t: Ticket, restore = false) {
    this.ticket = t;
    this.completed = false;
    this.a.shell.root.classList.remove('vw-arrange');
    this.p.ticket = t.id;
    this.save();
    if (this.top) (this.top.querySelector('.vw-top-title') as HTMLElement).textContent = `Студия «${STUDIO}» · день ${t.day}`;
    // мир, камера, окно изнанки
    this.worldFor(t.stage);
    const cam = t.cam ? CAM_POINTS[t.cam] : null;
    if (cam) this.a.rig.cut(cam);
    this.a.setSoundLayer(false);
    this.setDock(t.tab ?? 'systems', t.tabNote ?? '');
    if (t.soundProg) this.a.selectSoundProgram(t.soundProg);
    this.ctx = { a: this.a, t0: performance.now(), s0: this.a.sound.time, ev: [], f: {}, name: this.name, phone: LIGHT };
    t.setup?.(this.ctx);
    this.followed = '';
    this.nudged = 0;
    this.beatAt = performance.now();
    // чат: на восстановлении — история дня без «печатает…»
    if (restore && this.list) {
      this.list.innerHTML = '';
      this.dayHeader(t.day);
      for (const x of TICKETS.filter((y) => y.day === t.day && TICKETS.indexOf(y) < TICKETS.indexOf(t))) {
        x.intro.forEach((s) => this.bubble({ who: x.from, text: s }));
        if (this.p.done.includes(x.id)) this.list.appendChild(el('div', 'vw-done', `✓ ${esc(x.short)}`));
      }
    } else if (TICKETS.indexOf(t) > 0 && TICKETS[TICKETS.indexOf(t) - 1].day !== t.day) this.dayHeader(t.day);
    if (this.card) this.card.innerHTML = '';
    this.say(
      t.intro.map((s) => ({ who: t.from, text: s })),
      () => this.renderCard(),
    );
  }

  private renderCard() {
    const t = this.ticket,
      c = this.ctx;
    if (!t || !c || !this.card) return;
    const card = this.card;
    card.innerHTML = '';
    const P = PEOPLE[t.from];
    const head = el('div', 'vw-ticket');
    head.innerHTML = `<div class="lbl">Тикет от ${esc(P.gen)}${t.counted ? ` · ${COUNTED.indexOf(t) + 1} из ${COUNTED.length}` : ''}</div><div class="tt">${esc(t.task)}</div>`;
    card.appendChild(head);
    if (t.hint) {
      const h = el('details', 'vw-hint');
      h.innerHTML = `<summary>Подсказка</summary>${esc(t.hint)}`;
      card.appendChild(h);
    }
    for (const k of t.controls ?? []) card.appendChild(this.control(k, c));
    const row = el('div', 'vw-row');
    // телефон: пока расставляешь кубики, окно изнанки спрятано — все кубики видны; после запуска оно возвращается
    const arrange = (t.controls ?? []).some((k) => k === 'cubes' || k === 'cubesRemove');
    this.a.shell.root.classList.toggle('vw-arrange', arrange);
    for (const ac of t.actions(c))
      row.appendChild(
        btn(ac.label, 'vw-btn ' + (ac.alt ? 'alt' : 'main'), () => {
          this.a.shell.root.classList.remove('vw-arrange');
          ac.run(c);
        }),
      );
    if (row.children.length) card.appendChild(row);
    this.scroll();
  }

  /** поля тикета: таблицы, имя, кубики, погода */
  private control(k: string, c: Ctx): HTMLElement {
    const a = this.a;
    const box = el('div', 'vw-ctl');
    const seg = (label: string, vals: [string, string][], cur: () => string, set: (v: string) => void) => {
      box.appendChild(el('div', 'vw-ctl-l', label));
      const r = el('div', 'vw-seg');
      const draw = () => r.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur()));
      for (const [v, l] of vals) {
        const b = btn(l, 'vw-chip');
        b.dataset.v = v;
        b.onclick = () => (set(v), draw());
        r.appendChild(b);
      }
      draw();
      box.appendChild(r);
    };
    if (k === 'disk')
      seg('Таблица «движок» · скорость диска', [['600', '600 КБ/с'], ['200', '200'], ['60', '60'], ['20', '20']], () => String(a.tables.движок.скорость_диска_кб), (v) => ((a.tables.движок.скорость_диска_кб = Number(v)), a.tables.touch()));
    if (k === 'mass')
      seg('Таблица «машины» · седан · масса', [['1400', '1400 кг'], ['300', '300'], ['40', '40'], ['4', '4 кг']], () => String(a.tables.машины[0].масса), (v) => ((a.tables.машины[0].масса = Number(v)), a.tables.touch()));
    if (k === 'weather') seg('Таблица «мир» · время суток', [['день', 'день'], ['ночь', 'ночь']], () => a.tables.погода.время, (v) => a.setWeather(v as 'день' | 'ночь', 'нет'));
    if (k === 'fog') seg('Кадр · туман', [['1', 'вкл'], ['0', 'выкл']], () => (a.pipeline.opts.fog ? '1' : '0'), (v) => a.frameOpts({ fog: v === '1' }));
    if (k === 'dogs') {
      box.appendChild(el('div', 'vw-ctl-l', 'Таблица «мир» — кто живёт в мире'));
      const rows = el('div', 'vw-world');
      const draw = () => (rows.innerHTML = a.tables.мир.map((r) => `<span>${esc(r.имя)}</span>`).join(''));
      draw();
      box.appendChild(rows);
      box.appendChild(btn('+ собаки', 'vw-chip', () => (a.addLife('собаки'), draw())));
    }
    if (k === 'name') {
      const r = el('div', 'vw-row');
      const inp = el('input', 'vw-in') as HTMLInputElement;
      inp.placeholder = 'твоё имя';
      inp.value = this.name;
      const out = el('div', 'vw-num');
      r.append(
        inp,
        btn('Узнать число', 'vw-btn main', () => {
          if (!inp.value.trim()) return;
          c.f.nameNum = nameNumber(inp.value);
          out.textContent = `«${inp.value.trim()}» = ${c.f.nameNum}`;
          if (!this.name) {
            this.name = inp.value.trim();
            this.p.name = this.name;
            this.save();
          }
        }),
      );
      box.append(r, out);
    }
    if (k === 'cubes' || k === 'cubesRemove') {
      box.appendChild(el('div', 'vw-ctl-l', k === 'cubes' ? 'Кубики миссии — порядок сверху вниз' : 'Кубики миссии'));
      const ul = el('div', 'vw-cubes');
      const draw = () => {
        ul.innerHTML = '';
        const cubes = c.f.cubes as MissionCube[];
        cubes.forEach((cb, i) => {
          const row = el('div', 'vw-cube');
          const def = COMMANDS[cb.cmd];
          row.innerHTML = `<span class="i">${i + 1}</span><span class="t">${esc(def?.title ?? cb.cmd)}</span>`;
          if (k === 'cubes') {
            row.append(
              btn('↑', 'vw-mini', () => {
                if (i > 0) [cubes[i - 1], cubes[i]] = [cubes[i], cubes[i - 1]];
                draw();
              }),
              btn('↓', 'vw-mini', () => {
                if (i < cubes.length - 1) [cubes[i + 1], cubes[i]] = [cubes[i], cubes[i + 1]];
                draw();
              }),
            );
          } else
            row.append(
              btn('✕', 'vw-mini', () => {
                cubes.splice(i, 1);
                draw();
              }),
            );
          ul.appendChild(row);
        });
      };
      draw();
      box.appendChild(ul);
    }
    return box;
  }

  private complete() {
    const t = this.ticket,
      c = this.ctx;
    if (!t || !c) return;
    this.completed = true;
    if (!this.p.done.includes(t.id)) this.p.done.push(t.id);
    this.save();
    haptic('success');
    this.buildHeadCount();
    if (this.card) {
      // у проверки телефона карточку с результатом оставляем — там «Поделиться»
      if (t.id !== 'phone') this.card.innerHTML = '';
      this.card.appendChild(el('div', 'vw-ok', `✓ ${esc(t.short)}`));
    }
    if (t.id === 'release') {
      this.p.released = true;
      this.save();
      setTimeout(() => this.release(), 400);
      return;
    }
    const i = TICKETS.indexOf(t);
    const next = TICKETS[i + 1];
    this.say(t.done(c), () => {
      if (!next) return;
      if (next.day !== t.day && DAY_END[t.day]) {
        this.say([{ who: 'шеф', text: DAY_END[t.day] }], () => this.cardButtons([[`День ${next.day} →`, () => this.openTicket(next)]]));
      } else this.cardButtons([['Дальше', () => this.openTicket(next)]]);
    });
  }
  private buildHeadCount() {
    const s = this.panel?.querySelector('.vw-chathead span');
    if (s) s.textContent = `${this.p.done.filter((d) => COUNTED.some((t) => t.id === d)).length} из ${COUNTED.length} тикетов`;
  }

  // ───────── проверка телефона ─────────
  phoneTest() {
    this.mode = 'phone';
    this.clearScreen();
    this.enterLayout(`Сколько людей потянет мой ${DEVICE}?`);
    this.worldFor(8);
    this.a.rig.cut({ pos: [-6, 26, 30], look: [-4, 0, 2], fov: 50 });
    this.setDock('limit', 'окно «Предел»: время такта по цехам');
    this.phonePanel(this.panel!, false);
  }

  private phonePanel(host: HTMLElement, inStory: boolean) {
    host.querySelector('.vw-phone')?.remove();
    const box = el('div', 'vw-phone');
    box.innerHTML = `<div class="vw-ph-title">Сколько людей потянет твой ${DEVICE}?</div>
      <div class="vw-ph-sub">В квартал по десять заходят прохожие: у каждого тело, ходьба, шаги и тридцать деталей в кадре. Кадр должен успевать за 33 тысячных секунды.</div>`;
    const count = el('div', 'vw-ph-count', '—');
    const bar = el('div', 'vw-ph-bar');
    const line = el('div', 'vw-ph-line', '');
    box.append(count, bar, line);
    const go = btn('Начать проверку', 'vw-btn main big', () => {
      go.remove();
      this.startLimit((n, phase, ms) => {
        this.p.phone = n;
        this.save();
        if (inStory && this.ctx) this.ctx.f.result = n;
        this.phoneResult(box, n, phase, ms, inStory);
      });
    });
    box.appendChild(go);
    host.appendChild(box);
    this.phoneUi = { count, bar, line, box };
  }

  private startLimit(onDone: (n: number, phase: string, ms: number) => void) {
    const a = this.a;
    a.load(8, 'quarter', 'live');
    a.setTempo('real');
    a.rig.cut({ pos: [-6, 26, 30], look: [-4, 0, 2], fov: 50 });
    this.setDock('limit', 'окно «Предел»: время такта по цехам');
    const pr = PRESETS.find((p) => p.name === 'Толпа')!;
    a.runScript(pr.name, pr.cubes);
    this.limit = { onDone, started: a.engine.tickNo };
  }

  private phoneResult(box: HTMLElement, n: number, phase: string, ms: number, inStory: boolean) {
    const r = el('div', 'vw-result');
    r.innerHTML = `<div class="big">${n ? `Твой ${DEVICE} потянул <b>${n}</b> ${plural(n)}` : `Твой ${DEVICE} не потянул даже первых <b>10</b> человек`}</div>
      <div>А в больших городах в играх вокруг тебя — сотни.</div>
      <div class="dim">Больше всего времени съел цех «${esc(phase)}»: ${ms.toFixed(1).replace('.', ',')} мс из 33.</div>
      <div class="dim small">Результат примерный: он зависит от нагрева, заряда и браузера.</div>`;
    const row = el('div', 'vw-row');
    row.append(
      btn('Поделиться', 'vw-btn main', () => share(`Мой ${DEVICE} потянул ${n} ${plural(n)} в движке «${ENGINE_NAME}». А сколько потянет твой?`)),
      btn('Ещё раз', 'vw-btn alt', () => {
        r.remove();
        this.phonePanel(this.panel!, inStory);
      }),
    );
    if (!inStory) row.appendChild(btn('Домой', 'vw-btn alt', () => this.home()));
    r.appendChild(row);
    box.appendChild(r);
  }

  private limitFrame() {
    const a = this.a,
      L = this.limit;
    if (!L) return;
    const s = a.runner.scripts.find((x) => x.name === 'Толпа' && x.startTick >= L.started);
    if (!s || s.state !== 'done') return;
    this.limit = null;
    const lv = a.limitView;
    const over = lv?.overflowAt ?? 0;
    const samples = lv?.samples ?? [];
    // уместилось — последнее число людей до перебора (так же считает окно «Предел»)
    const n = over ? Math.max(0, ...samples.filter((x) => x.n < over).map((x) => x.n)) : (a.crowd?.people.length ?? 0);
    const fit = samples.filter((x) => x.n <= n).pop() ?? samples[samples.length - 1];
    // в мире остаются те, кто поместился: на экране одно число
    if (over && a.crowd && a.crowd.people.length > n) a.crowd.remove(a.crowd.people.length - n, a.anim.walkers);
    if (this.phoneUi && fit) this.phoneUi.final = { n, total: fit.total, ms: fit.ms, over };
    let top: Phase = 'render';
    if (fit) for (const ph of ['render', 'physics', 'anim', 'sound'] as Phase[]) if (fit.ms[ph] > fit.ms[top]) top = ph;
    L.onDone(n, PHASE_RU[top], fit ? fit.ms[top] : 0);
  }

  private phoneUiFrame() {
    const u = this.phoneUi;
    if (!u) return;
    const a = this.a;
    // проверка кончилась — счётчик стоит на результате (тот же замер, что в итоге и в окне «Предел»)
    const F = u.final;
    const avg = F ? { total: F.total, ms: F.ms } : a.engine.stats.median(30);
    const people = F ? F.n : (a.crowd?.people.length ?? 0);
    u.count.innerHTML = `<b>${people}</b> ${plural(people)} · такт <b>${avg.total.toFixed(1).replace('.', ',')}</b> мс`;
    u.bar.innerHTML = '';
    for (const ph of ['render', 'physics', 'anim', 'sound', 'scripts', 'loader'] as Phase[]) {
      const w = (avg.ms[ph] / FRAME_BUDGET_MS) * 100;
      if (w < 0.3) continue;
      const seg = el('div', 'seg');
      seg.style.width = Math.min(100, w) + '%';
      seg.style.background = PHASE_COLORS[ph];
      seg.title = PHASE_RU[ph];
      u.bar.appendChild(seg);
    }
    u.bar.classList.toggle('over', avg.total > FRAME_BUDGET_MS);
    u.line.textContent = F
      ? F.over
        ? `Кадр помещается. При ${F.over} людях он уже не помещается в 33 мс`
        : ''
      : avg.total > FRAME_BUDGET_MS
        ? 'Кадр не помещается в 33 мс — проверяю ещё секунду'
        : this.limit
          ? 'Кадр помещается — добавляем ещё десять'
          : '';
  }

  // ───────── каждый кадр ─────────
  private frame(_dt: number) {
    if (this.mode === 'story' && this.ticket && this.ctx && !this.completed) {
      const t = this.ticket,
        c = this.ctx;
      if (t.id === 'phone' && c.f.start && !c.f.started && this.panel) {
        c.f.started = true;
        this.phonePanel(this.card!, true);
        (this.card!.querySelector('.vw-phone .vw-btn.main.big') as HTMLButtonElement | null)?.click();
      }
      if (t.check(c)) this.complete();
      else {
        const msg = t.fail?.(c);
        if (msg && !c.f['fail:' + msg]) {
          c.f['fail:' + msg] = true;
          this.say([{ who: t.from, text: msg }]);
        }
      }
      // полминуты тишины — коллега пишет сам (не больше двух раз, и не пока движок что-то делает)
      const busy = !!this.a.runner.active || !!this.limit || this.typing;
      if (!busy && this.nudged < 2 && performance.now() - this.beatAt > NUDGE_AFTER_MS && this.card?.querySelector('.vw-ticket')) {
        const lines = NUDGES[t.id] ?? (t.hint ? [t.hint] : []);
        const line = lines[Math.min(this.nudged, lines.length - 1)];
        this.nudged++;
        this.beatAt = performance.now();
        if (line) this.say([{ who: t.from, text: line }]);
      }
      // камера едет за машиной, когда она в пути
      const act = this.a.runner.active;
      if (act && (act.cube.cmd === 'drive_window' || act.cube.cmd === 'drive_to') && this.followed !== act.script.name + act.script.pc) {
        this.followed = act.script.name + act.script.pc;
        const car = this.a.findCar(act.cube.args.машина || 'седан');
        if (car) this.a.rig.followTarget(() => car.root.position.clone(), FOLLOW_OFFSET, 48, 0.35);
      }
    }
    this.limitFrame();
    if (++this.uiTick % 6 === 0) this.phoneUiFrame();
    if (this.uiTick % 3 === 0) this.declutter();
  }

  /** подписи в мире не налезают друг на друга и на плашки слоя: близкую поднимаем выше, некуда — прячем */
  private declutter() {
    const layer = document.querySelector('.labels-layer') as HTMLElement | null;
    if (!layer || layer.style.display === 'none') return;
    const busy: DOMRect[] = [];
    for (const sel of ['.vw-top', '.vw-float']) {
      const e = document.querySelector(sel);
      if (e) busy.push(e.getBoundingClientRect());
    }
    const prio = (t: string) => (/седан|купе/.test(t) ? 3 : /Водитель|Напарник/.test(t) ? 2 : /Прохож/.test(t) ? 0 : 1);
    const tags = ([...layer.children] as HTMLElement[]).filter((e) => e.style.display !== 'none' && e.textContent);
    tags.sort((a, b) => prio(b.textContent!) - prio(a.textContent!));
    for (const e of tags) {
      e.style.translate = '';
      e.style.visibility = '';
    }
    // подпись, обрезанная краем окна мира, читается как обрывок — её прячем
    const vp = this.a.shell.viewport.getBoundingClientRect();
    const inside = (r: DOMRect) => r.left >= vp.left - 1 && r.right <= vp.right + 1 && r.top >= vp.top - 1 && r.bottom <= vp.bottom + 1;
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 1 && b.top < a.bottom + 1;
    for (const e of tags) {
      const r = e.getBoundingClientRect();
      let placed = false;
      for (let k = 0; k < 3 && !placed; k++) {
        const dy = -k * (r.height + 3);
        const rr = new DOMRect(r.x, r.y + dy, r.width, r.height);
        if (!inside(rr) || busy.some((b) => hit(b, rr))) continue;
        if (dy) e.style.translate = `0 ${dy}px`;
        busy.push(rr);
        placed = true;
      }
      if (!placed) e.style.visibility = 'hidden';
    }
  }

  // ───────── все тикеты ─────────
  // ───────── миссии от зрителей ─────────
  community() {
    this.mode = 'tickets';
    this.leaveLayout();
    backButton(() => this.home());
    this.a.shell.setClean(true);
    const s = this.overlay('vw-list');
    const list = communityMissions().filter((m) => !m.errors.length);
    s.appendChild(el('div', 'vw-h', `Миссии от зрителей <span>${list.length}</span>`));
    s.appendChild(el('div', 'vw-note', 'Миссии из кубиков-приказов, которые лежат в папке missions/ на GitHub: прислать свою может любой. Первые — наши, для образца. Открой миссию и нажми ▶ «Запустить» в панели «Скрипт».'));
    for (const m of list) {
      const r = el('button', 'vw-tk vw-cm');
      r.innerHTML = `<span class="c">${list.indexOf(m) + 1}</span><span class="t"><b>${esc(m.name)}</b>${m.about ? `<br><small>${esc(m.about)}</small>` : ''}</span><span class="w">${esc(m.author)}<br><small>глава ${m.stage}</small></span>`;
      r.onclick = () => this.workshop({ stage: m.stage, cubes: m.cubes }, { name: m.name, author: m.author });
      s.appendChild(r);
    }
    s.appendChild(btn('Домой', 'vw-btn alt', () => this.home()));
  }

  tickets() {
    this.mode = 'tickets';
    this.leaveLayout();
    backButton(() => this.home());
    this.a.shell.setClean(true);
    const s = this.overlay('vw-list');
    const done = this.p.done.filter((d) => COUNTED.some((t) => t.id === d)).length;
    s.appendChild(el('div', 'vw-h', `Все тикеты <span>${done} из ${COUNTED.length}</span>`));
    const prog = el('div', 'vw-prog');
    prog.innerHTML = `<div style="width:${(done / COUNTED.length) * 100}%"></div>`;
    s.appendChild(prog);
    for (const d of DAYS) {
      s.appendChild(el('div', 'vw-day', `День ${d.n} · ${esc(d.title)}`));
      for (const t of TICKETS.filter((x) => x.day === d.n && x.counted)) {
        const ok = this.p.done.includes(t.id);
        const r = el('button', 'vw-tk' + (ok ? ' ok' : ''));
        r.innerHTML = `<span class="c">${ok ? '✓' : COUNTED.indexOf(t) + 1}</span><span class="t">${esc(t.short)}</span><span class="w" style="color:${PEOPLE[t.from].color}">${esc(PEOPLE[t.from].name)}</span>`;
        r.onclick = () => {
          this.p.started = true;
          this.p.ticket = t.id;
          this.save();
          this.story();
        };
        s.appendChild(r);
      }
    }
    if (done === COUNTED.length) s.appendChild(el('div', 'vw-badge', 'Значок «Собрал движок целиком»'));
    const row = el('div', 'vw-row');
    const again = btn('Начать неделю заново', 'vw-btn alt', () => {
      if (!again.dataset.sure) {
        again.dataset.sure = '1';
        again.textContent = 'Точно? Галочки пропадут — нажми ещё раз';
        return;
      }
      this.p = { v: 1, started: false, ticket: TICKETS[0].id, done: [], phone: this.p.phone, name: this.p.name };
      this.save();
      this.story();
    });
    row.append(btn('Домой', 'vw-btn alt', () => this.home()), again);
    s.appendChild(row);
  }

  // ───────── релиз ─────────
  release() {
    this.mode = 'release';
    this.leaveLayout();
    backButton(() => this.home());
    this.worldFor(8);
    this.a.shell.setClean(true);
    this.a.rig.orbitAround(new THREE_V(0, 0, 0), { radius: 40, height: 18, a0: 0, a1: Math.PI * 2, dur: 120, fov: 44, lookY: 1 });
    const s = this.overlay('vw-release');
    const me = this.name || 'Ты';
    const all = this.p.done.filter((d) => COUNTED.some((t) => t.id === d)).length === COUNTED.length;
    const roll = el('div', 'vw-roll');
    roll.innerHTML = `
      <div class="r-studio">Студия «${STUDIO}» представляет</div>
      <div class="r-game">${GAME}</div>
      <div class="r-sec">Движок</div><div class="r-name">${esc(me)}</div>
      <div class="r-sec">Миссии</div><div class="r-name">${PEOPLE.лиза.name}</div>
      <div class="r-sec">Звук</div><div class="r-name">${PEOPLE.гоша.name}</div>
      <div class="r-sec">Свет и кадр</div><div class="r-name">${PEOPLE.вера.name}</div>
      <div class="r-sec">Анимация</div><div class="r-name">${PEOPLE.тимур.name}</div>
      <div class="r-sec">Продюсер</div><div class="r-name">${PEOPLE.олег.name}</div>
      <div class="r-sec">Шеф</div><div class="r-name">${PEOPLE.шеф.name}</div>
      <div class="r-sec">Музыка</div><div class="r-name">VividReality · Zane Little Music</div>
      <div class="r-sec">Радиоспектакль</div><div class="r-name">А. П. Чехов, «Предложение» · LibriVox</div>
      <div class="r-sec">Предел: ${DEVICE}</div><div class="r-name">${this.p.phone !== undefined ? this.p.phone + ' ' + plural(this.p.phone) : 'не проверяли'}</div>
      <div class="r-end">Спасибо, что дочитал</div>`;
    // титры едут в своём окне над значком и кнопками и уходят за его верхний край, а не под карточку
    const box = el('div', 'vw-rollbox');
    box.appendChild(roll);
    s.appendChild(box);
    const card = el('div', 'vw-relcard');
    card.innerHTML = `<div class="vw-badge">Значок «${all ? 'Собрал движок целиком' : 'Собрал движок за неделю'}»</div>`;
    const row = el('div', 'vw-row');
    row.append(
      btn('Поделиться', 'vw-btn main', () => share(`${me === 'Ты' ? 'Я' : me} собрал${me === 'Ты' ? '' : '(а)'} игровой движок за неделю в студии «${STUDIO}». Попробуй сам`)),
      btn('Все тикеты', 'vw-btn alt', () => this.tickets()),
      btn('Домой', 'vw-btn alt', () => this.home()),
    );
    card.appendChild(row);
    s.appendChild(card);
  }

  // ───────── авторы ─────────
  credits() {
    this.mode = 'credits';
    this.leaveLayout();
    backButton(() => this.home());
    this.a.shell.setClean(true);
    const s = this.overlay('vw-list vw-credits');
    s.appendChild(el('div', 'vw-h', 'Авторы музыки и звуков'));
    const body = el('div', 'vw-md');
    body.innerHTML = mdToHtml(creditsMd);
    s.appendChild(body);
    s.appendChild(btn('Домой', 'vw-btn alt', () => this.home()));
  }

  // ───────── мастерская и редактор ─────────
  workshop(m: { stage: number; cubes: MissionCube[] } | null, from?: { name: string; author: string }) {
    this.mode = 'workshop';
    this.leaveLayout();
    this.clearScreen();
    backButton(() => this.home());
    this.a.shell.setClean(false);
    this.a.load(m ? m.stage : 8, this.a.defaultLevel(m ? m.stage : 8), 'live');
    // своя миссия начинается с чистого листа: без чужих кубиков (раньше тут оставалась «Толпа» главы 8)
    this.a.loadMission(m ? (from ? from.name : 'Миссия из ссылки') : 'Моя миссия', m ? m.cubes : []);
    if (window.matchMedia('(max-width: 820px)').matches) this.a.shell.setTab('script');
    this.float = el('div', 'vw-float');
    const toast = el('div', 'vw-toast');
    this.float.append(
      btn('← Студия', 'vw-btn alt', () => this.home()),
      btn('Поделиться миссией', 'vw-btn main', () => {
        const d = this.a.missionDraft();
        if (!d.cubes.length) return void (toast.textContent = 'Сначала собери миссию: «+ Добавить кубик…»');
        const code = encodeMission(this.a.engine.stage, d.cubes);
        if (!code) return void (toast.textContent = `Слишком длинная миссия: в ссылку влезает до ${MAX_CUBES} кубиков`);
        const link = appLink(code);
        navigator.clipboard?.writeText(link).catch(() => {});
        toast.textContent = `Ссылка на миссию скопирована (${code.length} знаков)`;
        share(`Моя миссия в движке «${ENGINE_NAME}»: ${d.cubes.length} кубиков. Открой и запусти`, code);
      }),
      toast,
    );
    if (m) toast.textContent = from ? `Миссия «${from.name}» от ${from.author} — нажми ▶ «Запустить» в панели «Скрипт»` : 'Тебе прислали миссию — нажми ▶ «Запустить» в панели «Скрипт»';
    else toast.textContent = 'Собери миссию: «+ Добавить кубик…» в панели «Скрипт», потом ▶ «Запустить»';
    document.body.appendChild(this.float);
  }

  editor() {
    this.mode = 'editor';
    this.leaveLayout();
    this.clearScreen();
    backButton(() => this.home());
    this.a.shell.setClean(false);
    this.a.load(8, 'quarter', 'live');
    this.float = el('div', 'vw-float small');
    this.float.append(btn('← Студия', 'vw-btn alt', () => this.home()));
    document.body.appendChild(this.float);
  }

  /** для проверок фоновым Chrome: перейти прямо к экрану или тикету */
  debugGoto(where: string) {
    if (where === 'home') return this.home();
    if (where === 'phone') return this.phoneTest();
    if (where === 'tickets') return this.tickets();
    if (where === 'release') return this.release();
    if (where === 'credits') return this.credits();
    if (where === 'workshop') return this.workshop(decodeMission(encodeMission(3, PRESETS.find((p) => p.name === 'Таран витрины')!.cubes) ?? '') ?? null);
    if (where === 'editor') return this.editor();
    if (where === 'community') return this.community();
    if (where.startsWith('ticket:')) {
      this.p.started = true;
      this.p.ticket = where.slice(7);
      return this.story();
    }
    if (where === 'story') return this.story();
  }
  get progress() {
    return this.p;
  }
  get current() {
    return { ticket: this.ticket?.id, completed: this.completed, f: this.ctx?.f };
  }
}


function plural(n: number) {
  const a = n % 10,
    b = n % 100;
  return a === 1 && b !== 11 ? 'человека' : 'человек';
}

/** простой перевод CREDITS.md в HTML: заголовки, абзацы, списки, таблицы, `код` */
function mdToHtml(md: string) {
  const inline = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  const out: string[] = [];
  const lines = md.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^#\s/.test(l)) continue;
    if (/^##\s/.test(l)) out.push(`<h3>${inline(l.replace(/^##\s/, ''))}</h3>`);
    else if (/^\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\|/.test(lines[i])) {
        if (!/^\|[-\s|]+\|$/.test(lines[i])) rows.push(lines[i].split('|').slice(1, -1).map((x) => x.trim()));
        i++;
      }
      i--;
      out.push('<table>' + rows.map((r, k) => '<tr>' + r.map((x) => (k ? `<td>${inline(x)}</td>` : `<th>${inline(x)}</th>`)).join('') + '</tr>').join('') + '</table>');
    } else if (/^- /.test(l)) out.push(`<p class="li">${inline(l.slice(2))}</p>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  return out.join('');
}
