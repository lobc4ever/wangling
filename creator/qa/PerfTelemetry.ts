export type Quality = 'high' | 'medium' | 'low';
export type RunConfig = { fps: 30 | 60; quality: Quality; build: string; source: 'web' | 'wechat-tool' | 'wechat-device' };
export type Counters = { drawCalls?: number; triangles?: number; heapBytes?: number };
type Load = { name: string; cache: 'cold' | 'warm'; attempt: number; network: 'online' | 'offline' | 'unknown' };
type LoadResult = Load & { ms: number; result: 'ok' | 'failed'; error?: string };
type Flash = { start: number; end: number | null; firstFrameMs: number | null };

type WeChat = {
  getDeviceInfo?(): Record<string, unknown>;
  getAppBaseInfo?(): Record<string, unknown>;
  getSystemInfoSync?(): Record<string, unknown>;
};
type Platform = {
  wx?: WeChat;
  navigator?: { userAgent?: string };
  performance?: { now(): number; memory?: { usedJSHeapSize?: number } };
};

export interface TelemetryHost {
  /** One callback per presented engine frame. Return the unsubscribe function. */
  afterDraw(callback: () => void): () => void;
  counters?(): Counters;
  /** Supply the actual, already initialized graphics backend. */
  webgl?(): 'WebGL 1' | 'WebGL 2' | null;
  /** Same monotonic clock domain as launchAt and timing events. */
  now?(): number;
  /** Show text on a floating diagnostic label, or hide it on null. */
  panel?(text: string | null): void;
}

export interface StressScene {
  /** Prepare the fixed arena, requested cap and quality before sampling. */
  prepare(config: RunConfig): void | Promise<void>;
  visibleEnemies(): number;
  /** Invoke real input. On actual visual start, call markFlashStart. */
  flash(index: number): void;
  /** Restore the original game configuration and end the diagnostic. */
  dispose(): void;
}

function tryRead(read: () => Record<string, unknown> | undefined) {
  try { return read() ?? {}; } catch { return {}; }
}

function environment(platform: Platform) {
  const { wx } = platform;
  const device = tryRead(() => wx?.getDeviceInfo?.());
  const app = tryRead(() => wx?.getAppBaseInfo?.());
  const legacy = wx && (!device.model || !device.system || !app.version || !app.SDKVersion)
    ? tryRead(() => wx.getSystemInfoSync?.()) : {};
  const field = (key: string, source: Record<string, unknown>) =>
    typeof (source[key] ?? legacy[key]) === 'string' ? String(source[key] ?? legacy[key]) : null;
  return {
    platform: field('platform', device), model: field('model', device), system: field('system', device),
    wechat: field('version', app), baseLibrary: field('SDKVersion', app),
    userAgent: wx ? null : platform.navigator?.userAgent ?? null,
  };
}

const DURATION = 60_000;
const FLASH_COUNT = 30;
const ENEMIES = 24;

function frameStats(values: number[]) {
  values.sort((a, b) => a - b);
  const percentile = (p: number) => values[Math.ceil(values.length * p) - 1] ?? null;
  return { samples: values.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99) };
}

function maximum(a: number | null, b: number | undefined) {
  return b !== undefined && Number.isFinite(b) && b >= 0 ? Math.max(a ?? 0, b) : a;
}

export class PerfTelemetry {
  private enabled = false;
  private generation = 0;
  private stopRun: (() => void) | null = null;
  private running = false;
  private startupMs: number | null = null;
  private launchAt: number | null = null;
  private loadResults: LoadResult[] = [];
  private hiddenTransitions = 0;
  private flashAllowed = 0;
  private flashes: Flash[] = [];
  private gc: { atMs: number; durationMs: number; source: string }[] = [];
  private readonly host: TelemetryHost;
  private readonly platform: Platform;
  private readonly now: () => number;

  constructor(host: TelemetryHost, platform: Platform = globalThis) {
    this.host = host;
    this.platform = platform;
    this.now = host.now ?? (() => this.platform.performance?.now() ?? Date.now());
  }

  enable(launchAt?: number) {
    if (this.enabled) return;
    this.enabled = true;
    this.generation++;
    this.launchAt = launchAt ?? null;
    this.startupMs = null;
    this.loadResults = [];
    this.hiddenTransitions = 0;
  }

  disable() {
    this.enabled = false;
    this.stopRun?.();
    this.host.panel?.(null);
  }

  markFirstScreen() {
    if (this.enabled && this.startupMs === null && this.launchAt !== null) {
      const elapsed = this.now() - this.launchAt;
      if (elapsed >= 0) this.startupMs = elapsed;
    }
  }

  markHidden() {
    if (this.enabled) this.hiddenTransitions++;
  }

  /** An event from the accepted action, in the frame clock domain. */
  markFlashStart() {
    if (this.running && this.flashes.length < this.flashAllowed && !this.flashes.some(f => f.end === null)) {
      this.flashes.push({ start: this.now(), end: null, firstFrameMs: null });
    }
  }

  markFlashEnd() {
    const last = this.flashes[this.flashes.length - 1];
    if (this.running && last?.end === null) last.end = this.now();
  }

  /** Only call with a measured event from an engine/platform profiler. */
  markGc(durationMs: number, source: string) {
    if (this.running && Number.isFinite(durationMs) && durationMs >= 0 && source) {
      this.gc.push({ atMs: this.now(), durationMs, source });
    }
  }

  /** Wrap the actual load, preserving its result and failure semantics. */
  async measureLoad<T>(load: Load, perform: () => T | Promise<T>): Promise<T> {
    if (!this.enabled) return perform();
    const start = this.now();
    const generation = this.generation;
    const record = (result: LoadResult['result'], error?: string) => {
      if (this.enabled && generation === this.generation) {
        this.loadResults.push({ ...load, ms: this.now() - start, result, error });
      }
    };
    try {
      const value = await perform();
      record('ok');
      return value;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      record('failed', typeof code === 'number' ? String(code) : undefined);
      throw error;
    }
  }

  async runStandard(config: RunConfig, scene: StressScene) {
    if (!this.enabled || this.running) throw new Error('Enable telemetry and finish the current run first');
    this.running = true;
    this.flashes = [];
    this.gc = [];
    this.flashAllowed = 0;
    const hiddenAtStart = this.hiddenTransitions;
    const generation = this.generation;
    let detach: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await scene.prepare(config);
      if (!this.enabled || generation !== this.generation) throw new Error('Telemetry cancelled');
      const platform = environment(this.platform);
      const webgl = this.host.webgl?.() ?? null;
      const intervals: number[] = [];
      const inAction: number[] = [];
      let start = 0;
      let previous: number | undefined;
      let nextReadout = 0;
      let wrongEnemyFrames = 0;
      let minimumEnemies = Infinity;
      let maximumEnemies = -Infinity;
      let long = 0;
      let drawCalls: number | null = null;
      let triangles: number | null = null;
      let heapBytes: number | null = null;
      let heapSource: string | null = null;
      const longThresholdMs = config.fps === 60 ? 25 : 50;

      const elapsedMs = await new Promise<number>((resolve, reject) => {
        this.stopRun = () => reject(new Error('Telemetry cancelled'));
        timer = setTimeout(() => reject(new Error('Timed out waiting for drawn frames')), 75_000);
        detach = this.host.afterDraw(() => {
          try {
            const time = this.now();
            if (previous === undefined) start = time;
            const elapsed = time - start;
            const enemies = scene.visibleEnemies();
            if (!Number.isInteger(enemies) || enemies < 0) throw new Error('Invalid visible enemy count');
            if (enemies !== ENEMIES) wrongEnemyFrames++;
            minimumEnemies = Math.min(minimumEnemies, enemies);
            maximumEnemies = Math.max(maximumEnemies, enemies);
            if (previous !== undefined && time > previous) {
              const interval = time - previous;
              intervals.push(interval);
              if (interval > longThresholdMs) long++;
              // Flash intervals are disjoint, so examine the latest action.
              const flash = this.flashes[this.flashes.length - 1];
              if (flash && flash.start <= time) {
                flash.firstFrameMs ??= interval;
                if (previous < (flash.end ?? time) + 150) inAction.push(interval);
              }
            }
            previous = time;
            // Graphics peaks sample every draw, heap and panel update once per second.
            const counters = this.host.counters?.();
            drawCalls = maximum(drawCalls, counters?.drawCalls);
            triangles = maximum(triangles, counters?.triangles);
            if (elapsed >= nextReadout || elapsed >= DURATION) {
              const hostHeap = counters?.heapBytes;
              const webHeap = this.platform.performance?.memory?.usedJSHeapSize;
              if (heapSource === 'host' || (heapSource === null && maximum(null, hostHeap) !== null)) {
                heapBytes = maximum(heapBytes, hostHeap);
                heapSource = 'host';
              } else if (maximum(null, webHeap) !== null) {
                heapBytes = maximum(heapBytes, webHeap);
                heapSource = 'performance.memory';
              }
              this.host.panel?.(`${config.fps} FPS · ${config.quality} · ${webgl ?? '?'}\n`
                + `${Math.min(60, Math.floor(elapsed / 1000))}/60 s · ${enemies}/24 敌 · ${this.flashes.length}/30 闪\n`
                + `Draw ${drawCalls ?? '—'} · Tri ${triangles ?? '—'} · 长帧 ${long}`);
              nextReadout += 1000;
            }
            if (elapsed >= DURATION) {
              detach?.();
              detach = undefined;
              resolve(elapsed);
            } else if (this.flashAllowed < FLASH_COUNT && elapsed >= 500 + 2000 * this.flashAllowed) {
              if (elapsed >= 2500 + 2000 * this.flashAllowed) throw new Error('Missed a scheduled flash');
              this.flashAllowed++;
              scene.flash(this.flashAllowed);
            }
          } catch (error) {
            detach?.();
            detach = undefined;
            reject(error);
          }
        });
      });
      const frames = frameStats(intervals);
      const action = frameStats(inAction);
      const longRatio = intervals.length ? long / intervals.length : null;
      const p95LimitMs = config.fps === 60 ? 16.7 : 33.3;
      const hiddenTransitions = this.hiddenTransitions - hiddenAtStart;
      const valid = wrongEnemyFrames === 0 && this.flashes.length === FLASH_COUNT && hiddenTransitions === 0
        && this.flashes.every(f => f.end !== null && f.firstFrameMs !== null)
        && frames.p95Ms !== null && action.p95Ms !== null;
      const frameGatePassed = valid && frames.p95Ms! <= p95LimitMs && action.p95Ms! <= p95LimitMs
        && longRatio !== null && longRatio <= 0.01;
      const loads = this.loadResults.slice();
      const offlineRetries = loads.filter(row => row.network === 'offline' && row.result === 'failed')
        .map(({ name, cache, attempt }) => {
          const retry = loads.find(row => row.name === name && row.cache === cache && row.attempt > attempt
            && row.network === 'online' && row.result === 'ok');
          return { name, failedAttempt: attempt, recovered: !!retry, successfulAttempt: retry?.attempt ?? null };
        });
      this.host.panel?.(`P95 ${frames.p95Ms?.toFixed(2) ?? '—'} ms · 闪身窗 ${action.p95Ms?.toFixed(2) ?? '—'} ms\n`
        + `长帧 ${longRatio === null ? '—' : (100 * longRatio).toFixed(2) + '%'} · ${!valid ? '无效' : frameGatePassed ? '通过帧门槛' : '超帧门槛'}`);

      return {
        schema: 1, config, platform, webgl, elapsedMs, valid, frameGatePassed, startupMs: this.startupMs,
        firstFlashFrameMs: this.flashes[0]?.firstFrameMs ?? null, frames, action, hiddenTransitions,
        enemies: { expected: ENEMIES, min: minimumEnemies, max: maximumEnemies, wrongEnemyFrames },
        flashes: this.flashes.map(f => ({
          startMs: f.start - start, endMs: f.end === null ? null : f.end - start, firstFrameMs: f.firstFrameMs,
        })),
        longFrames: { thresholdMs: longThresholdMs, count: long, ratio: longRatio },
        thresholds: { p95Ms: p95LimitMs, longRatio: 0.01 },
        rendering: { peakDrawCalls: drawCalls, peakTriangles: triangles },
        memory: { peakSampledHeapBytes: heapBytes, heapSource, gcEvents: this.gc.map(event => ({
          ...event, atMs: event.atMs - start,
        })) },
        packages: loads, offlineRetries,
      };
    } finally {
      clearTimeout(timer);
      detach?.();
      this.stopRun = null;
      try { scene.dispose(); } finally { this.running = false; }
    }
  }
}
