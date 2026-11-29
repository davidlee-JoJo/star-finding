import type { Filters, Layers, Settings, Weights } from '../core/types';
import { DEFAULT_FILTERS, DEFAULT_SETTINGS, DEFAULT_STRICT, DEFAULT_WEIGHTS } from '../core/score';
import { TYPE_LABELS, TYPE_ORDER } from './list';

export interface SettingsDialogOptions {
  dialog: HTMLDialogElement;
  settings: Settings;
  filters: Filters;
  onSettings: (settings: Settings) => void;
  onFilters: (filters: Filters) => void;
}

function bindSlider(
  root: HTMLElement,
  id: string,
  outputId: string,
  format: (value: number) => string,
  apply: (value: number) => void,
): void {
  const input = root.querySelector<HTMLInputElement>(`#${id}`);
  const output = root.querySelector<HTMLOutputElement>(`#${outputId}`);
  if (!input || !output) return;
  const sync = () => {
    const value = Number(input.value);
    output.textContent = format(value);
    apply(value);
  };
  input.addEventListener('input', sync);
}

export class SettingsDialog {
  private options: SettingsDialogOptions;
  private settings: Settings;
  private filters: Filters;

  constructor(options: SettingsDialogOptions) {
    this.options = options;
    this.settings = structuredClone(options.settings);
    this.filters = structuredClone(options.filters);
    this.bind();
  }

  private bind(): void {
    const root = this.options.dialog;

    for (const key of ['alt', 'mag', 'sb', 'size', 'moon'] as (keyof Weights)[]) {
      bindSlider(
        root,
        `w-${key}`,
        `out-w-${key}`,
        (value) => value.toFixed(2),
        (value) => {
          this.settings = { ...this.settings, weights: { ...this.settings.weights, [key]: value } };
          this.emitSettings();
        },
      );
    }

    bindSlider(root, 'strict-alt', 'out-strict-alt', (value) => `${value}°`, (value) => {
      this.settings = { ...this.settings, strict: { ...this.settings.strict, alt: value } };
      this.emitSettings();
    });
    bindSlider(root, 'strict-mag', 'out-strict-mag', (value) => value.toFixed(1), (value) => {
      this.settings = { ...this.settings, strict: { ...this.settings.strict, mag: value } };
      this.emitSettings();
    });
    bindSlider(root, 'strict-moon', 'out-strict-moon', (value) => value.toFixed(1), (value) => {
      this.settings = { ...this.settings, strict: { ...this.settings.strict, moon: value } };
      this.emitSettings();
    });
    bindSlider(root, 'fov', 'out-fov', (value) => `${value.toFixed(1)}°`, (value) => {
      this.settings = { ...this.settings, fov: value };
      this.emitSettings();
    });

    for (const key of ['constellations', 'milkyway', 'planets', 'dso', 'labels', 'grid'] as (keyof Layers)[]) {
      const input = root.querySelector<HTMLInputElement>(`#layer-${key}`);
      input?.addEventListener('change', () => {
        this.settings = { ...this.settings, layers: { ...this.settings.layers, [key]: Boolean(input.checked) } };
        this.emitSettings();
      });
    }

    root.querySelector('#btn-reset-settings')?.addEventListener('click', () => {
      this.settings = structuredClone(DEFAULT_SETTINGS);
      this.filters = structuredClone(DEFAULT_FILTERS);
      this.sync();
      this.emitSettings();
      this.emitFilters();
    });

    this.sync();
  }

  private emitSettings(): void {
    this.options.onSettings(this.settings);
  }

  private emitFilters(): void {
    this.options.onFilters(this.filters);
  }

  sync(): void {
    const root = this.options.dialog;
    const setValue = (id: string, value: string) => {
      const input = root.querySelector<HTMLInputElement>(`#${id}`);
      if (input) input.value = value;
    };
    const setText = (id: string, value: string) => {
      const output = root.querySelector<HTMLOutputElement>(`#${id}`);
      if (output) output.textContent = value;
    };

    setValue('w-alt', String(this.settings.weights.alt));
    setValue('w-mag', String(this.settings.weights.mag));
    setValue('w-sb', String(this.settings.weights.sb));
    setValue('w-size', String(this.settings.weights.size));
    setValue('w-moon', String(this.settings.weights.moon));
    setText('out-w-alt', this.settings.weights.alt.toFixed(2));
    setText('out-w-mag', this.settings.weights.mag.toFixed(2));
    setText('out-w-sb', this.settings.weights.sb.toFixed(2));
    setText('out-w-size', this.settings.weights.size.toFixed(2));
    setText('out-w-moon', this.settings.weights.moon.toFixed(2));

    setValue('strict-alt', String(this.settings.strict.alt));
    setValue('strict-mag', String(this.settings.strict.mag));
    setValue('strict-moon', String(this.settings.strict.moon));
    setText('out-strict-alt', `${this.settings.strict.alt}°`);
    setText('out-strict-mag', this.settings.strict.mag.toFixed(1));
    setText('out-strict-moon', this.settings.strict.moon.toFixed(1));

    setValue('fov', String(this.settings.fov));
    setText('out-fov', `${this.settings.fov.toFixed(1)}°`);

    for (const key of ['constellations', 'milkyway', 'planets', 'dso', 'labels', 'grid'] as (keyof Layers)[]) {
      const input = root.querySelector<HTMLInputElement>(`#layer-${key}`);
      if (input) input.checked = this.settings.layers[key];
    }
  }

  setFilters(filters: Filters): void {
    this.filters = structuredClone(filters);
  }

  open(): void {
    this.sync();
    this.options.dialog.showModal();
  }
}

export interface FilterPanelOptions {
  form: HTMLFormElement;
  filters: Filters;
  onChange: (filters: Filters) => void;
}

export class FilterPanel {
  private options: FilterPanelOptions;
  private filters: Filters;
  private typeContainer: HTMLElement;
  private toggleButton: HTMLButtonElement | null;

  constructor(options: FilterPanelOptions) {
    this.options = options;
    this.filters = structuredClone(options.filters);
    const root = options.form;
    this.typeContainer = root.querySelector<HTMLElement>('#type-filters')!;
    this.toggleButton = document.querySelector<HTMLButtonElement>('#btn-filters');
    this.buildTypes();
    this.bind();
    this.sync();
  }

  private buildTypes(): void {
    this.typeContainer.replaceChildren();
    for (const type of TYPE_ORDER) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = type;
      input.checked = this.filters.types.includes(type);
      input.addEventListener('change', () => {
        const types = [...this.typeContainer.querySelectorAll<HTMLInputElement>('input:checked')].map(
          (el) => el.value as Filters['types'][number],
        );
        this.filters = { ...this.filters, types };
        this.emit();
      });
      label.append(input, document.createTextNode(TYPE_LABELS[type]));
      this.typeContainer.appendChild(label);
    }
  }

  private bind(): void {
    const root = this.options.form;

    const sliders: [string, string, (value: number) => string, (value: number) => void][] = [
      ['f-min-alt', 'out-min-alt', (v) => `${v}°`, (v) => (this.filters = { ...this.filters, minAlt: v })],
      ['f-max-mag', 'out-max-mag', (v) => v.toFixed(1), (v) => (this.filters = { ...this.filters, maxMag: v })],
      ['f-max-sb', 'out-max-sb', (v) => v.toFixed(1), (v) => (this.filters = { ...this.filters, maxSb: v })],
      ['f-min-size', 'out-min-size', (v) => `${v}%`, (v) => (this.filters = { ...this.filters, minSizeRatio: v / 100 })],
      ['f-max-moon', 'out-max-moon', (v) => (v >= 10 ? '∞' : v.toFixed(1)), (v) => (this.filters = { ...this.filters, maxMoon: v })],
    ];

    for (const [id, outputId, format, apply] of sliders) {
      const input = root.querySelector<HTMLInputElement>(`#${id}`);
      const output = root.querySelector<HTMLOutputElement>(`#${outputId}`);
      input?.addEventListener('input', () => {
        const value = Number(input.value);
        if (output) output.textContent = format(value);
        apply(value);
        this.emit();
      });
    }

    root.querySelector('#f-only-messier')?.addEventListener('change', (event) => {
      this.filters = { ...this.filters, onlyMessier: (event.target as HTMLInputElement).checked };
      this.emit();
    });
    root.querySelector('#f-only-visible')?.addEventListener('change', (event) => {
      this.filters = { ...this.filters, onlyVisible: (event.target as HTMLInputElement).checked };
      this.emit();
    });

    root.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
      this.filters = structuredClone(DEFAULT_FILTERS);
      this.sync();
      this.emit();
    });

    this.toggleButton?.addEventListener('click', () => {
      const expanded = this.toggleButton?.getAttribute('aria-expanded') === 'true';
      this.toggleButton?.setAttribute('aria-expanded', String(!expanded));
      root.hidden = expanded;
    });
  }

  private emit(): void {
    this.options.onChange(this.filters);
  }

  sync(): void {
    const root = this.options.form;
    const setValue = (id: string, value: number) => {
      const input = root.querySelector<HTMLInputElement>(`#${id}`);
      if (input) input.value = String(value);
    };
    const setText = (id: string, value: string) => {
      const output = root.querySelector<HTMLOutputElement>(`#${id}`);
      if (output) output.textContent = value;
    };
    setValue('f-min-alt', this.filters.minAlt);
    setValue('f-max-mag', this.filters.maxMag);
    setValue('f-max-sb', this.filters.maxSb);
    setValue('f-min-size', Math.round(this.filters.minSizeRatio * 100));
    setValue('f-max-moon', this.filters.maxMoon);
    setText('out-min-alt', `${this.filters.minAlt}°`);
    setText('out-max-mag', this.filters.maxMag.toFixed(1));
    setText('out-max-sb', this.filters.maxSb.toFixed(1));
    setText('out-min-size', `${Math.round(this.filters.minSizeRatio * 100)}%`);
    setText('out-max-moon', this.filters.maxMoon >= 10 ? '∞' : this.filters.maxMoon.toFixed(1));

    const messier = root.querySelector<HTMLInputElement>('#f-only-messier');
    if (messier) messier.checked = this.filters.onlyMessier;
    const visible = root.querySelector<HTMLInputElement>('#f-only-visible');
    if (visible) visible.checked = this.filters.onlyVisible;

    for (const input of this.typeContainer.querySelectorAll<HTMLInputElement>('input')) {
      input.checked = this.filters.types.includes(input.value as Filters['types'][number]);
    }
  }

  setFilters(filters: Filters): void {
    this.filters = structuredClone(filters);
    this.sync();
  }
}

export { DEFAULT_SETTINGS, DEFAULT_WEIGHTS, DEFAULT_STRICT };
