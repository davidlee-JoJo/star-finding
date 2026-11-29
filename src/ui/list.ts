import type { DsoPhoto, DsoType, Filters, ScoredDso, SolarBody } from '../core/types';
import { compassLabel, formatClock } from '../core/math';
import { moonPhaseName } from '../core/astro';

export const TYPE_LABELS: Record<DsoType, string> = {
  galaxy: '星系',
  'open-cluster': '疏散星團',
  'globular-cluster': '球狀星團',
  'planetary-nebula': '行星狀星雲',
  nebula: '星雲',
  'supernova-remnant': '超新星殘骸',
};

export const TYPE_ORDER: DsoType[] = [
  'galaxy',
  'open-cluster',
  'globular-cluster',
  'planetary-nebula',
  'nebula',
  'supernova-remnant',
];

type ColumnKey = 'rank' | 'name' | 'type' | 'mag' | 'alt' | 'az' | 'score';

interface RowModel {
  key: string;
  rank: number;
  name: string;
  type: string;
  mag: string;
  alt: number;
  az: number;
  score: number;
  moonPenalty: number;
  dsoId: string;
  isMessier: boolean;
}

export interface ListOptions {
  table: HTMLTableElement;
  tbody: HTMLTableSectionElement;
  empty: HTMLElement;
  wrapper: HTMLElement;
  status: HTMLElement;
  search: HTMLInputElement;
  onSelect: (dsoId: string) => void;
  onStatus: (message: string) => void;
  photoFor: (dsoId: string) => DsoPhoto | null;
  aliasesFor: (dsoId: string) => string[];
}

const COLLATOR = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });
const MAX_ROWS = 150;

export class DsoList {
  private options: ListOptions;
  private items: ScoredDso[] = [];
  private rows = new Map<string, HTMLTableRowElement>();
  private sortKey: ColumnKey = 'score';
  private sortDirection: 'ascending' | 'descending' = 'descending';
  private query = '';
  private activeId: string | null = null;

  constructor(options: ListOptions) {
    this.options = options;
    this.attach();
  }

  setItems(items: ScoredDso[]): void {
    this.items = items;
    this.render();
  }

  setQuery(query: string): void {
    this.query = query.trim().toLowerCase();
    this.render();
  }

  setActive(dsoId: string | null): void {
    if (this.activeId === dsoId) return;
    if (this.activeId) this.rows.get(this.activeId)?.classList.remove('is-active');
    this.activeId = dsoId;
    if (dsoId) {
      const row = this.rows.get(dsoId);
      row?.classList.add('is-active');
      row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  private attach(): void {
    const { table, tbody } = this.options;

    table.addEventListener('command', (event) => {
      const commandEvent = event as unknown as Event & { command?: string; source?: HTMLButtonElement };
      if (commandEvent.command !== '--sort' || !commandEvent.source) return;
      this.sortBy(commandEvent.source);
    });

    if (!('commandForElement' in HTMLButtonElement.prototype)) {
      for (const button of table.tHead?.querySelectorAll<HTMLButtonElement>('button[command="--sort"]') ?? []) {
        button.addEventListener('click', () => this.sortBy(button));
      }
    }

    tbody.addEventListener('click', (event) => {
      const row = (event.target as HTMLElement).closest<HTMLTableRowElement>('tr[data-id]');
      if (!row) return;
      const id = row.dataset.id;
      if (id) this.options.onSelect(id);
    });

    tbody.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const row = (event.target as HTMLElement).closest<HTMLTableRowElement>('tr[data-id]');
      if (!row?.dataset.id) return;
      event.preventDefault();
      this.options.onSelect(row.dataset.id);
    });

    this.options.search.addEventListener('input', () => this.setQuery(this.options.search.value));
  }

  private sortBy(button: HTMLButtonElement): void {
    const th = button.closest('th');
    if (!th) return;
    const header = th as HTMLTableCellElement;
    const key = this.keyForColumn(header.cellIndex);
    if (!key) return;

    this.sortDirection =
      header.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
    for (const other of this.options.table.tHead?.rows[0]?.cells ?? []) other.removeAttribute('aria-sort');
    header.setAttribute('aria-sort', this.sortDirection);
    this.sortKey = key;
    this.render();
    this.announce(`依 ${button.textContent?.trim() ?? ''} ${this.sortDirection === 'ascending' ? '升冪' : '降冪'}排序，共 ${this.items.length} 筆`);
  }

  private keyForColumn(index: number): ColumnKey | null {
    return (['rank', 'name', 'type', 'mag', 'alt', 'az', 'score'] as ColumnKey[])[index] ?? null;
  }

  private announce(message: string): void {
    this.options.status.textContent = message;
    this.options.onStatus(message);
  }

  private filtered(): RowModel[] {
    const models: RowModel[] = [];
    this.items.forEach((item, index) => {
      if (this.query) {
        const haystack = `${item.dso.label} ${item.dso.id} ${item.dso.common.join(' ')} ${item.dso.aliases.join(' ')} ${item.dso.con}`
          .toLowerCase();
        if (!haystack.includes(this.query)) return;
      }
      models.push({
        key: item.dso.id,
        rank: index + 1,
        name: item.dso.label,
        type: TYPE_LABELS[item.dso.type] ?? item.dso.type,
        mag: item.dso.mag === null ? '—' : item.dso.mag.toFixed(1),
        alt: item.alt,
        az: item.az,
        score: item.score,
        moonPenalty: item.moonPenalty,
        dsoId: item.dso.id,
        isMessier: Boolean(item.dso.m),
      });
    });

    const factor = this.sortDirection === 'ascending' ? 1 : -1;
    models.sort((a, b) => {
      switch (this.sortKey) {
        case 'rank':
          return factor * (a.rank - b.rank);
        case 'name':
          return factor * COLLATOR.compare(a.name, b.name);
        case 'type':
          return factor * COLLATOR.compare(a.type, b.type);
        case 'mag':
          return factor * COLLATOR.compare(a.mag, b.mag);
        case 'alt':
          return factor * (a.alt - b.alt);
        case 'az':
          return factor * (a.az - b.az);
        case 'score':
        default:
          return factor * (a.score - b.score);
      }
    });
    return models;
  }

  private render(): void {
    const { tbody, empty } = this.options;
    const models = this.filtered();
    const visible = models.slice(0, MAX_ROWS);
    this.rows.clear();
    tbody.replaceChildren();

    for (const model of visible) {
      const row = document.createElement('tr');
      row.dataset.id = model.dsoId;
      row.tabIndex = 0;

      const rankCell = document.createElement('td');
      rankCell.className = 'num';
      rankCell.dataset.label = '#';
      rankCell.textContent = String(model.rank);
      row.appendChild(rankCell);

      const nameCell = document.createElement('th');
      nameCell.scope = 'row';
      nameCell.className = 'name-cell';

      const photo = this.options.photoFor(model.dsoId);
      if (photo) {
        const figure = document.createElement('img');
        figure.className = 'dso-thumb';
        // Prefer the copy bundled with the site; fall back to the Commons
        // thumbnail only if that file is missing.
        figure.src = photo.local || photo.thumb;
        figure.alt = '';
        figure.loading = 'lazy';
        figure.decoding = 'async';
        figure.width = 44;
        figure.height = 44;
        figure.referrerPolicy = 'no-referrer';
        nameCell.appendChild(figure);
      }

      const text = document.createElement('span');
      text.className = 'name-text';

      const primary = document.createElement('span');
      primary.className = 'name-primary';
      primary.textContent = model.name;
      text.appendChild(primary);

      const names = this.options.aliasesFor(model.dsoId);
      if (names.length) {
        const alias = document.createElement('span');
        alias.className = 'name-alias';
        alias.textContent = names.join(' · ');
        text.appendChild(alias);
      }

      nameCell.appendChild(text);
      row.appendChild(nameCell);

      const typeCell = document.createElement('td');
      typeCell.dataset.label = '類型';
      typeCell.textContent = model.type;
      row.appendChild(typeCell);

      const magCell = document.createElement('td');
      magCell.className = 'num';
      magCell.dataset.label = '星等';
      magCell.textContent = model.mag;
      row.appendChild(magCell);

      const altCell = document.createElement('td');
      altCell.className = 'num';
      altCell.dataset.label = '高度';
      altCell.textContent = `${model.alt.toFixed(0)}°`;
      row.appendChild(altCell);

      const azCell = document.createElement('td');
      azCell.className = 'num';
      azCell.dataset.label = '方位';
      azCell.textContent = compassLabel(model.az);
      row.appendChild(azCell);

      const scoreCell = document.createElement('td');
      scoreCell.className = 'num';
      scoreCell.dataset.label = '分數';
      const scoreWrap = document.createElement('span');
      scoreWrap.className = 'score-cell';
      const bar = document.createElement('span');
      bar.className = 'score-bar';
      const fill = document.createElement('i');
      fill.style.inlineSize = `${Math.max(2, Math.min(100, model.score))}%`;
      bar.appendChild(fill);
      const value = document.createElement('span');
      value.textContent = model.score.toFixed(0);
      scoreWrap.append(bar, value);
      scoreCell.appendChild(scoreWrap);
      row.appendChild(scoreCell);

      if (model.isMessier) row.classList.add('is-messier');
      if (model.dsoId === this.activeId) row.classList.add('is-active');
      tbody.appendChild(row);
      this.rows.set(model.dsoId, row);
    }

    if (models.length > MAX_ROWS) {
      const more = document.createElement('tr');
      more.className = 'more-row';
      more.setAttribute('aria-hidden', 'true');
      const cell = document.createElement('td');
      cell.colSpan = 7;
      cell.textContent = `另有 ${models.length - MAX_ROWS} 個目標未列出，請收窄篩選條件`;
      more.appendChild(cell);
      tbody.appendChild(more);
    }

    empty.hidden = models.length > 0;
  }
}

export interface SolarTableOptions {
  tbody: HTMLTableSectionElement;
  wrapper: HTMLElement;
  readout: HTMLElement;
}

export class SolarTable {
  private options: SolarTableOptions;

  constructor(options: SolarTableOptions) {
    this.options = options;
  }

  setBodies(bodies: SolarBody[], date: Date, moonPhase: number): void {
    const { tbody, readout } = this.options;
    tbody.replaceChildren();
    for (const body of bodies) {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = `${body.symbol} ${body.name}`;
      row.appendChild(name);

      const cells: [string, string][] = [
        ['星等', body.mag.toFixed(2)],
        ['高度', `${body.alt.toFixed(0)}°`],
        ['方位', compassLabel(body.az)],
        ['視直徑', `${body.diameter.toFixed(body.diameter < 10 ? 1 : 0)}″`],
        ['相位', body.key === 'moon' ? moonPhaseName(moonPhase, true) : `${Math.round(body.phase * 100)}%`],
      ];
      for (const [label, text] of cells) {
        const td = document.createElement('td');
        td.className = 'num';
        td.dataset.label = label;
        td.textContent = text;
        row.appendChild(td);
      }
      tbody.appendChild(row);
    }
    const minutes = date.getHours() * 60 + date.getMinutes();
    readout.textContent = `太陽系天體位置 · ${formatClock(minutes)}`;
  }
}

export function buildTypeFilters(container: HTMLElement, selected: DsoType[], onChange: (types: DsoType[]) => void): void {
  container.replaceChildren();
  for (const type of TYPE_ORDER) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = type;
    input.checked = selected.includes(type);
    input.addEventListener('change', () => {
      const checked = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')].map(
        (el) => el.value as DsoType,
      );
      onChange(checked);
    });
    label.append(input, document.createTextNode(TYPE_LABELS[type]));
    container.appendChild(label);
  }
}

export function filtersFromInputs(root: HTMLElement): Partial<Filters> {
  const value = (id: string) => Number((root.querySelector<HTMLInputElement>(`#${id}`)?.value ?? '0'));
  return {
    minAlt: value('f-min-alt'),
    maxMag: value('f-max-mag'),
    maxSb: value('f-max-sb'),
    minSizeRatio: value('f-min-size') / 100,
    maxMoon: value('f-max-moon'),
    onlyMessier: Boolean(root.querySelector<HTMLInputElement>('#f-only-messier')?.checked),
    onlyVisible: Boolean(root.querySelector<HTMLInputElement>('#f-only-visible')?.checked),
  };
}
