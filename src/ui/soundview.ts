// Окно «Звук» — изнанка звукового цеха:
//   • очередь: столбик у каждой заявки — громкость там, где стоит слушатель; заявки выстроены по
//     высоте, первые сто проходят в колонки, остальные идут молча;
//   • программа звука: из каких деталей собран звук и по какой ветке он прошёл только что;
//   • мотор из зёрен: запись, нарезанная на зёрна, и какое зерно звучит сейчас;
//   • последние заявки «сыграй меня» от мира.
import { FONT_MONO, FONT_UI, UI } from '../config';
import type { SoundSystem, EngineSound } from '../audio/mixer';
import { MAX_LIVE } from '../audio/mixer';
import { CAT_COLORS, NODE_KINDS, PROGRAMS, nodeText, type Cat, type SNode } from '../audio/programs';
import { FitCanvas, button, h, num } from './dom';

const PICK: [string, string][] = [
  ['шаги', 'Шаги'],
  ['вывеска', 'Вывеска'],
  ['мяч о стол', 'Мяч'],
  ['мотор', 'Мотор'],
  ['витрина', 'Витрина'],
  ['птица', 'Птица'],
  ['сверчок', 'Сверчок'],
];

const KIND_COLORS: Record<SNode['t'], string> = {
  запись: '#8fa3c7',
  случайный: '#6fcf8e',
  разом: '#4fb3d9',
  повтор: '#a3968a',
  если: '#e0a64a',
  посчитай: '#d9739a',
  'от движения': '#b98ce0',
  зёрна: '#f0a43a',
};

export class SoundView {
  private c: FitCanvas;
  private last = 0;
  private bar: HTMLElement;
  private chips = new Map<string, HTMLButtonElement>();
  prog = 'шаги';
  readonly audioBtn: HTMLButtonElement;
  audioState = 'колонки выключены — нажми «Включить звук»';
  private wave = new Map<string, Float32Array>();

  constructor(
    parent: HTMLElement,
    private S: SoundSystem,
  ) {
    parent.innerHTML = '';
    const wrap = h('div', 'snd-wrap');
    this.bar = h('div', 'snd-bar');
    this.bar.appendChild(h('span', 'lbl', 'Программа звука:'));
    for (const [k, t] of PICK) {
      const b = button(t, PROGRAMS[k].name, 'chip' + (k === this.prog ? ' on' : ''));
      b.onclick = () => this.select(k);
      this.chips.set(k, b);
      this.bar.appendChild(b);
    }
    this.bar.appendChild(h('span', 'spacer'));
    this.audioBtn = button('Включить звук', 'Браузер играет звук только после нажатия', 'btn accent');
    this.bar.appendChild(this.audioBtn);
    const area = h('div', 'snd-canvas');
    wrap.append(this.bar, area);
    parent.appendChild(wrap);
    this.c = new FitCanvas(area);
  }

  select(k: string) {
    this.prog = k;
    for (const [kk, b] of this.chips) b.classList.toggle('on', kk === k);
  }

  /** форма волны записи мотора: максимум по столбикам — для полосы зёрен */
  private waveOf(id: string, cols: number) {
    const key = id + ':' + cols;
    let w = this.wave.get(key);
    if (w) return w;
    const buf = this.S.bank.buffers.get(id);
    w = new Float32Array(cols);
    if (buf) {
      const x = buf.getChannelData(0);
      const step = x.length / cols;
      for (let c = 0; c < cols; c++) {
        let m = 0;
        for (let i = Math.floor(c * step); i < Math.floor((c + 1) * step); i += 4) m = Math.max(m, Math.abs(x[i]));
        w[c] = m;
      }
    }
    this.wave.set(key, w);
    return w;
  }

  draw() {
    if (!this.c.visible()) return;
    const now = performance.now();
    if (now - this.last < 33) return;
    this.last = now;
    this.c.fit();
    const g = this.c.g;
    const { w, h: H } = this.c;
    g.fillStyle = UI.bg;
    g.fillRect(0, 0, w, H);
    const S = this.S;
    const leftW = Math.floor(w * 0.5);
    const midW = Math.floor(w * 0.27);
    this.drawQueue(g, 12, 8, leftW - 20, H - 14);
    sep(g, leftW, H);
    if (this.prog === 'мотор') this.drawEngine(g, leftW + 12, 8, midW - 20, H - 14, S.engines[0] ?? null);
    else this.drawProgram(g, leftW + 12, 8, midW - 20, H - 14);
    sep(g, leftW + midW, H);
    this.drawRequests(g, leftW + midW + 12, 8, w - leftW - midW - 22, H - 14);
  }

  private drawQueue(g: CanvasRenderingContext2D, x: number, y: number, w: number, hh: number) {
    const S = this.S;
    const n = S.sorted.length;
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.text;
    g.textBaseline = 'alphabetic';
    g.fillText(fit(g, 'Очередь: громкость каждой заявки там, где стоит слушатель', w), x, y + 12);
    g.font = `500 11px ${FONT_MONO}`;
    g.fillStyle = UI.dim;
    g.fillText(fit(g, `заявок ${n} · в колонках ${S.liveCount} · молча ${n - S.liveCount} · пересчёт каждые 15 мс, № ${S.mixFrames}`, w), x, y + 28);
    g.fillStyle = UI.faint;
    g.fillText(fit(g, this.audioState, w), x, y + 43);
    const px = x + 40,
      py = y + 56,
      pw = w - 42,
      ph = hh - 56 - 42;
    const top = 0,
      bot = -120;
    const Y = (db: number) => py + ((top - Math.max(bot, Math.min(top, db))) / (top - bot)) * ph;
    g.strokeStyle = UI.line;
    g.lineWidth = 1;
    g.font = `500 10px ${FONT_MONO}`;
    for (let db = 0; db >= bot; db -= 20) {
      const yy = Math.round(Y(db)) + 0.5;
      g.beginPath();
      g.moveTo(px, yy);
      g.lineTo(px + pw, yy);
      g.stroke();
      g.fillStyle = UI.faint;
      g.textAlign = 'right';
      g.fillText(`${db} дБ`, px - 4, yy + 3);
    }
    g.textAlign = 'left';
    // по ширине: первые сто — крупно (40 % полосы), остальные — сжаты в оставшиеся 60 %
    const topW = pw * 0.4;
    const restN = Math.max(1, n - MAX_LIVE);
    const bwTop = topW / MAX_LIVE,
      bwRest = (pw - topW) / restN;
    for (let i = 0; i < n; i++) {
      const v = S.sorted[i];
      const yy = Y(v.level);
      const bx = i < MAX_LIVE ? px + i * bwTop : px + topW + (i - MAX_LIVE) * bwRest;
      const bw = i < MAX_LIVE ? bwTop - 0.6 : Math.max(0.5, bwRest - (bwRest > 2 ? 0.3 : 0));
      g.fillStyle = v.live ? CAT_COLORS[v.prog.cat as Cat] : '#3a4049';
      g.fillRect(bx, yy, bw, py + ph - yy);
    }
    g.font = `500 10px ${FONT_UI}`;
    g.fillStyle = UI.faint;
    g.fillText('1', px, py + ph + 11);
    g.fillText(String(MAX_LIVE), px + topW - 16, py + ph + 11);
    g.textAlign = 'right';
    g.fillText(`${n} · остальные сжаты по ширине`, px + pw, py + ph + 11);
    g.textAlign = 'left';
    // отсечка: первые сто
    const cx = px + topW;
    g.strokeStyle = UI.exec;
    g.setLineDash([4, 3]);
    g.beginPath();
    g.moveTo(cx + 0.5, py - 4);
    g.lineTo(cx + 0.5, py + ph);
    g.stroke();
    g.setLineDash([]);
    g.font = `600 11px ${FONT_UI}`;
    g.fillStyle = UI.exec;
    g.fillText(fit(g, `← первые ${MAX_LIVE}: в колонки`, pw - topW - 8), cx + 6, py + 10);
    g.fillStyle = UI.dim;
    g.fillText(fit(g, 'остальные идут молча, но цех помнит, где они в записи', pw - topW - 8), cx + 6, py + 25);
    // легенда
    let lx = px;
    const ly = py + ph + 27;
    g.font = `500 11px ${FONT_UI}`;
    for (const [cat, c] of S.byCat()) {
      const col = CAT_COLORS[cat as Cat];
      g.fillStyle = col;
      g.fillRect(lx, ly - 8, 8, 8);
      g.fillStyle = UI.dim;
      const s = `${cat} ${c.live}/${c.all}`;
      g.fillText(s, lx + 12, ly);
      lx += g.measureText(s).width + 24;
      if (lx > px + pw - 60) break;
    }
  }

  private drawProgram(g: CanvasRenderingContext2D, x: number, y: number, w: number, hh: number) {
    const p = PROGRAMS[this.prog];
    const trace = this.S.traces.get(this.prog) ?? new Set<string>();
    const kinds = new Set<string>();
    const walk = (n: SNode) => {
      kinds.add(n.t);
      if (n.t === 'случайный' || n.t === 'разом') n.items.forEach(walk);
      else if (n.t === 'повтор' || n.t === 'посчитай' || n.t === 'от движения') walk(n.item);
      else if (n.t === 'если') {
        walk(n.then);
        if (n.else) walk(n.else);
      }
    };
    walk(p.root);
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.text;
    g.fillText(fit(g, `Программа «${p.name}»`, w), x, y + 12);
    g.font = `500 11px ${FONT_UI}`;
    g.fillStyle = UI.dim;
    g.fillText(fit(g, `деталей: ${kinds.size} вида из ${NODE_KINDS.length} · шина «${p.bus}» · слышно до ${p.max} м`, w), x, y + 28);
    let yy = y + 50;
    const line = (n: SNode, depth: number, prefix: string) => {
      if (yy > y + hh - 4) return;
      const on = trace.has(n.id!);
      const lx = x + depth * 14;
      if (on) {
        g.fillStyle = 'rgba(240,164,58,0.12)';
        g.fillRect(x - 4, yy - 12, w, 17);
        g.fillStyle = UI.exec;
        g.fillRect(x - 4, yy - 12, 2, 17);
      }
      g.font = `500 11px ${FONT_UI}`;
      g.fillStyle = UI.faint;
      if (prefix) g.fillText(prefix, lx, yy);
      const kx = lx + (prefix ? g.measureText(prefix).width + 4 : 0);
      g.font = `600 10px ${FONT_MONO}`;
      const kw = g.measureText(n.t).width + 8;
      g.fillStyle = KIND_COLORS[n.t];
      g.globalAlpha = on ? 1 : 0.55;
      g.fillRect(kx, yy - 10, kw, 14);
      g.globalAlpha = 1;
      g.fillStyle = '#15171b';
      g.fillText(n.t, kx + 4, yy + 1);
      g.font = `500 11px ${FONT_UI}`;
      g.fillStyle = on ? UI.text : UI.dim;
      g.fillText(n.t === 'запись' ? n.file : nodeText(n), kx + kw + 6, yy + 1);
      yy += 18;
      if (n.t === 'случайный' || n.t === 'разом') n.items.forEach((c) => line(c, depth + 1, ''));
      else if (n.t === 'повтор' || n.t === 'посчитай' || n.t === 'от движения') line(n.item, depth + 1, '');
      else if (n.t === 'если') {
        line(n.then, depth + 1, 'да →');
        if (n.else) line(n.else, depth + 1, 'нет →');
      }
    };
    line(p.root, 0, '');
    if (this.prog === 'вывеска' && this.S.kinetic) {
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = UI.dim;
      g.fillText(`качание сейчас ${num(Math.abs(this.S.kinetic.sign.omega))} рад/с · скрипнула ${this.S.kinetic.count} раз · кубиков в миссии: 0`, x, Math.min(y + hh - 4, yy + 8));
    }
  }

  private drawEngine(g: CanvasRenderingContext2D, x: number, y: number, w: number, _hh: number, es: EngineSound | null) {
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.text;
    if (!es) {
      g.fillText('Мотор из зёрен', x, y + 12);
      g.font = `500 11px ${FONT_UI}`;
      g.fillStyle = UI.dim;
      g.fillText('В мире нет машины.', x, y + 30);
      return;
    }
    const d = es.picker.bank;
    const car = es.car;
    const angry = es.bank === 'engine_angry';
    g.fillText(`Мотор «${car.name}»: ${angry ? 'злая запись, V10' : 'запись V8'} · ${num(d.source_seconds[1] - d.source_seconds[0], 0)} с → ${d.grains.length} зёрен`, x, y + 12);
    g.font = `500 11px ${FONT_UI}`;
    g.fillStyle = es.mode === 'полный' ? UI.ok : UI.exec;
    const pend = es.pending ? ` · грузится «${es.pending.file}»…` : '';
    g.fillText(es.mode === 'полный' ? 'полная версия: все зёрна' : `машина прохожего: только ${d.loops.length} спокойных кусков${pend}`, x, y + 28);
    // полоса записи: форма волны, спокойные куски, текущее зерно
    const sy = y + 42,
      sh = 46;
    const cols = Math.max(50, Math.floor(w));
    const wave = this.waveOf(es.bank, cols);
    const total = d.source_seconds[1] - d.source_seconds[0];
    const X = (t: number) => x + (t / total) * w;
    g.fillStyle = UI.panel2;
    g.fillRect(x, sy, w, sh);
    for (const l of d.loops) {
      const a = d.grains[l.g0],
        b = d.grains[l.g1];
      g.fillStyle = 'rgba(92,201,138,0.22)';
      g.fillRect(X(a.s), sy, Math.max(1, X(b.s + b.d) - X(a.s)), sh);
    }
    g.fillStyle = '#6b7480';
    for (let c = 0; c < cols; c++) {
      const a = wave[c] * (sh / 2 - 2);
      g.fillRect(x + (c / cols) * w, sy + sh / 2 - a, Math.max(1, w / cols), a * 2);
    }
    const gr = d.grains[es.picker.g];
    if (gr) {
      const gx = X(gr.s);
      g.fillStyle = UI.exec;
      g.fillRect(gx - 1, sy - 3, Math.max(3, X(gr.s + gr.d) - gx + 2), sh + 6);
    }
    g.font = `500 10px ${FONT_UI}`;
    g.fillStyle = UI.faint;
    g.fillText('0 с', x, sy + sh + 12);
    g.textAlign = 'right';
    g.fillText(`${num(total, 0)} с`, x + w, sy + sh + 12);
    g.textAlign = 'left';
    g.fillStyle = 'rgba(92,201,138,0.8)';
    g.fillText('зелёным — спокойные куски', x + 40, sy + sh + 12);
    // обороты
    const ry = sy + sh + 30;
    g.fillStyle = UI.panel2;
    g.fillRect(x, ry, w, 10);
    const k = (car.rpm - 0.2) / 0.8;
    g.fillStyle = car.rpm > 0.85 ? UI.err : UI.exec;
    g.fillRect(x, ry, Math.max(2, w * Math.min(1, Math.max(0, k))), 10);
    g.font = `500 11px ${FONT_MONO}`;
    g.fillStyle = UI.text;
    const gear = car.gear === 0 ? 'нейтраль' : `передача ${car.gear}`;
    g.fillText(`обороты ${num(car.rpm)} (холостые 0,20 · предел 1,00) · ${gear} · газ ${Math.round(car.load * 100)} %`, x, ry + 26);
    g.fillStyle = UI.dim;
    if (gr) {
      g.fillText(`ищу в записи ${Math.round(es.target)} об/мин → зерно № ${es.picker.g + 1} (${gr.rpm} об/мин) · ×${num(es.picker.rate)}`, x, ry + 44);
      g.fillText(es.picker.loop >= 0 ? `ровные обороты: спокойный кусок ${es.picker.loop + 1} из ${d.loops.length}` : 'обороты меняются: зёрна по оборотам', x, ry + 62);
    }
  }

  private drawRequests(g: CanvasRenderingContext2D, x: number, y: number, w: number, hh: number) {
    const S = this.S;
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.text;
    const keys = this.prog === 'мяч о стол' ? ['мяч о стол', 'мяч о ракетку'] : [this.prog];
    let list = S.requests.filter((r) => keys.includes(r.key));
    const all = !list.length && ['птица', 'сверчок', 'мотор'].includes(this.prog);
    if (all) list = S.requests;
    g.fillText(fit(g, `Заявки «сыграй меня»${all ? '' : ' · ' + PROGRAMS[this.prog].name}`, w), x, y + 12);
    g.font = `500 11px ${FONT_UI}`;
    g.fillStyle = UI.dim;
    g.fillText(fit(g, `птицы спели ${S.birdCalls} раз · в списке — остальные`, w), x, y + 28);
    let yy = y + 48;
    for (const r of list) {
      if (yy > y + hh) break;
      const col = CAT_COLORS[PROGRAMS[r.key].cat];
      g.fillStyle = col;
      g.fillRect(x, yy - 8, 6, 6);
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = UI.faint;
      g.fillText(num(r.t, 1).padStart(6, ' '), x + 10, yy);
      g.font = `600 11px ${FONT_UI}`;
      g.fillStyle = UI.text;
      const head = `${r.from}`;
      g.fillText(head, x + 60, yy);
      const hw = g.measureText(head).width;
      g.font = `500 11px ${FONT_UI}`;
      g.fillStyle = UI.dim;
      g.fillText(fit(g, `${r.text ? r.text + ' → ' : ''}${r.files.join(' + ')}`, w - 66 - hw - 58), x + 66 + hw, yy);
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = r.level > -60 ? UI.ok : UI.faint;
      g.textAlign = 'right';
      g.fillText(`${Math.round(r.level)} дБ`, x + w, yy);
      g.textAlign = 'left';
      yy += 17;
    }
  }
}

function sep(g: CanvasRenderingContext2D, x: number, hh: number) {
  g.fillStyle = UI.line;
  g.fillRect(x, 6, 1, hh - 12);
}

function fit(g: CanvasRenderingContext2D, s: string, w: number) {
  if (g.measureText(s).width <= w) return s;
  while (s.length > 3 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s + '…';
}
