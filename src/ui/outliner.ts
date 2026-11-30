// «Мир» (список предметов уровня) и «Свойства» выбранного предмета — как в любом редакторе.
import * as THREE from 'three';
import type { Entity } from '../world/level';
import { jenkins, groupDigits } from '../core/hash';
import { h, num } from './dom';

export class OutlinerView {
  private list: HTMLElement;
  private sig = '';
  selected: Entity | null = null;
  onSelect: ((e: Entity | null) => void) | null = null;
  constructor(parent: HTMLElement) {
    this.list = h('div', 'outliner');
    parent.appendChild(this.list);
  }

  render(entities: Entity[]) {
    const sig = entities.map((e) => e.name).join('|') + '#' + (this.selected?.name ?? '');
    if (sig === this.sig) return;
    this.sig = sig;
    this.list.innerHTML = '';
    for (const e of entities) {
      const row = h('div', 'ol-row' + (e === this.selected ? ' sel' : ''));
      row.innerHTML = `<span class="ic ${icon(e.type)}"></span><span class="nm"></span><span class="ty"></span>`;
      (row.querySelector('.nm') as HTMLElement).textContent = e.name;
      (row.querySelector('.ty') as HTMLElement).textContent = e.type;
      row.onclick = () => this.select(this.selected === e ? null : e);
      this.list.appendChild(row);
    }
  }

  select(e: Entity | null) {
    this.selected = e;
    this.sig = '';
    this.onSelect?.(e);
  }
}

function icon(type: string) {
  if (type.includes('манекен') || type.includes('человек')) return 'i-ped';
  if (type.includes('машин')) return 'i-car';
  if (type.includes('тело')) return 'i-body';
  return 'i-obj';
}

export class InspectorView {
  private box: HTMLElement;
  private last = 0;
  constructor(parent: HTMLElement) {
    this.box = h('div', 'inspector');
    parent.appendChild(this.box);
  }

  render(e: Entity | null, force = false) {
    const now = performance.now();
    if (!force && now - this.last < 150) return;
    this.last = now;
    if (!e) {
      this.box.innerHTML = '<div class="empty">Ничего не выбрано. Выбери предмет в списке «Мир» или щёлкни по нему в окне мира.</div>';
      return;
    }
    const p = new THREE.Vector3();
    e.obj.getWorldPosition(p);
    const rows: [string, string][] = [
      ['имя', e.name],
      ['число имени', groupDigits(jenkins(e.name))],
      ['тип', e.type],
      ['положение, м', `${num(p.x, 2)}  ${num(p.y, 2)}  ${num(p.z, 2)}`],
      ...e.info(),
    ];
    this.box.innerHTML = '';
    for (const [k, v] of rows) {
      const r = h('div', 'prop');
      const a = h('span', 'k');
      a.textContent = k;
      const b = h('span', 'v');
      b.textContent = v;
      r.append(a, b);
      this.box.appendChild(r);
    }
  }
}
