import type { SkyConditions } from '../core/types';
import { formatClock } from '../core/math';
import type { NightWindow } from '../core/night';

export interface TimelineOptions {
  window: NightWindow;
  slider: HTMLInputElement;
  band: HTMLCanvasElement;
  labels: HTMLElement;
  readout: HTMLOutputElement;
  playButton: HTMLButtonElement;
  onTime: (date: Date) => void;
  onPlayState: (playing: boolean) => void;
}

const STEP_MINUTES = 1;

export class Timeline {
  private options: TimelineOptions;
  private playing = false;
  private raf = 0;
  private lastTick = 0;
  private conditions: SkyConditions | null = null;
  private value = 0;

  constructor(options: TimelineOptions) {
    this.options = options;
    this.attach();
    this.syncLabels();
    this.resize();
  }

  setWindow(window: NightWindow): void {
    this.options.window = window;
    this.value = Math.min(this.value, this.max());
    this.options.slider.max = String(this.max());
    this.syncLabels();
    this.drawBand();
  }

  setConditions(conditions: SkyConditions): void {
    this.conditions = conditions;
    this.drawBand();
  }

  setValue(date: Date): void {
    const window = this.options.window;
    const minutes = Math.round((date.getTime() - window.start.getTime()) / 60000);
    this.value = Math.max(0, Math.min(this.max(), minutes));
    this.options.slider.value = String(this.value);
    this.updateReadout();
  }

  currentDate(): Date {
    return new Date(this.options.window.start.getTime() + this.value * 60000);
  }

  private max(): number {
    return Math.max(1, Math.round(this.options.window.spanMinutes / STEP_MINUTES));
  }

  private attach(): void {
    const { slider, playButton } = this.options;
    slider.min = '0';
    slider.step = String(STEP_MINUTES);
    slider.max = String(this.max());

    slider.addEventListener('input', () => {
      this.value = Number(slider.value);
      this.stop();
      this.updateReadout();
      this.options.onTime(this.currentDate());
    });

    playButton.addEventListener('click', () => {
      if (this.playing) this.stop();
      else this.play();
    });

    const observer = new ResizeObserver(() => this.resize());
    observer.observe(this.options.band);
  }

  private play(): void {
    this.playing = true;
    this.lastTick = performance.now();
    this.options.playButton.setAttribute('aria-label', '暫停時間');
    this.options.playButton.querySelector('.icon-play')?.setAttribute('hidden', '');
    this.options.playButton.querySelector('.icon-pause')?.removeAttribute('hidden');
    this.options.onPlayState(true);

    const tick = (now: number) => {
      if (!this.playing) return;
      const elapsed = now - this.lastTick;
      if (elapsed >= 90) {
        this.lastTick = now;
        this.value = this.value >= this.max() ? 0 : this.value + 4;
        this.options.slider.value = String(this.value);
        this.updateReadout();
        this.options.onTime(this.currentDate());
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.options.playButton.setAttribute('aria-label', '播放時間');
    this.options.playButton.querySelector('.icon-play')?.removeAttribute('hidden');
    this.options.playButton.querySelector('.icon-pause')?.setAttribute('hidden', '');
    this.options.onPlayState(false);
  }

  private updateReadout(): void {
    const date = this.currentDate();
    const minutes = date.getHours() * 60 + date.getMinutes();
    this.options.readout.textContent = formatClock(minutes);
    this.options.slider.setAttribute('aria-valuetext', `當地時間 ${formatClock(minutes)}`);
    this.drawBand();
  }

  private syncLabels(): void {
    const { window, labels } = this.options;
    const marks = [
      { date: window.start, label: formatClock(window.start.getHours() * 60 + window.start.getMinutes()) },
      { date: window.sunset, label: '日落' },
      { date: window.astronomicalStart, label: '天文夜' },
      { date: window.astronomicalEnd, label: '天文夜結束' },
      { date: window.sunrise, label: '日出' },
      { date: window.end, label: formatClock(window.end.getHours() * 60 + window.end.getMinutes()) },
    ];
    labels.replaceChildren();
    const span = window.end.getTime() - window.start.getTime();
    for (const mark of marks) {
      const ratio = Math.max(0, Math.min(1, (mark.date.getTime() - window.start.getTime()) / span));
      const spanEl = document.createElement('span');
      spanEl.textContent = mark.label;
      spanEl.style.left = `${(ratio * 100).toFixed(2)}%`;
      labels.appendChild(spanEl);
    }
  }

  private resize(): void {
    const { band } = this.options;
    const rect = band.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    band.width = Math.max(1, Math.round(rect.width * dpr));
    band.height = Math.max(1, Math.round(rect.height * dpr));
    this.drawBand();
  }

  private drawBand(): void {
    const { band, window } = this.options;
    const ctx = band.getContext('2d');
    if (!ctx) return;
    const width = band.width;
    const height = band.height;
    ctx.clearRect(0, 0, width, height);

    const span = window.end.getTime() - window.start.getTime();
    const stops: { from: number; to: number; color: string }[] = [
      { from: window.start.getTime(), to: window.sunset.getTime(), color: '#3a4d78' },
      { from: window.sunset.getTime(), to: window.civilEnd.getTime(), color: '#6b5a8a' },
      { from: window.civilEnd.getTime(), to: window.nauticalEnd.getTime(), color: '#34406b' },
      { from: window.nauticalEnd.getTime(), to: window.astronomicalStart.getTime(), color: '#1d2745' },
      { from: window.astronomicalStart.getTime(), to: window.astronomicalEnd.getTime(), color: '#0a1024' },
      { from: window.astronomicalEnd.getTime(), to: window.sunrise.getTime(), color: '#1d2745' },
      { from: window.sunrise.getTime(), to: window.end.getTime(), color: '#6b5a8a' },
    ];

    for (const stop of stops) {
      const start = Math.max(0, (stop.from - window.start.getTime()) / span);
      const end = Math.min(1, (stop.to - window.start.getTime()) / span);
      if (end <= start) continue;
      ctx.fillStyle = stop.color;
      ctx.fillRect(start * width, 0, (end - start) * width, height);
    }

    if (this.conditions) {
      const ratio = this.value / this.max();
      ctx.fillStyle = 'rgba(255, 212, 121, 0.85)';
      ctx.fillRect(Math.max(0, ratio * width - 1), 0, 2, height);
    }
  }
}
