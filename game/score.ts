export interface ScoreParts { kills: number; combo: number; skill: number; clear: number }
export const CHAIN_MS = 2_500;
export const COUNTER_MS = 2_000;
export const multiplier = (chain: number) => chain >= 20 ? 2 : chain >= 10 ? 1.5 : 1;

export class Score {
  parts: ScoreParts = { kills: 0, combo: 0, skill: 0, clear: 0 };
  chain = 0;
  bestChain = 0;
  clean = true;
  lastKill = -Infinity;
  counterUntil = -Infinity;
  private clearAwarded = false;
  private credited = new Set<number>();

  snapshot() {
    return { parts: { ...this.parts }, chain: this.chain, bestChain: this.bestChain, clean: this.clean,
      lastKill: this.lastKill, counterUntil: this.counterUntil, clearAwarded: this.clearAwarded,
      credited: Array.from(this.credited) };
  }

  restore(saved: ReturnType<Score['snapshot']>) {
    const { credited, ...fields } = saved;
    Object.assign(this, fields);
    this.credited = new Set(credited);
  }

  get total() { return this.parts.kills + this.parts.combo + this.parts.skill + this.parts.clear; }

  expire(now: number) {
    if (now - this.lastKill > CHAIN_MS) this.chain = 0;
  }

  hit() {
    this.chain = 0;
    this.clean = false;
    this.counterUntil = -Infinity;
  }

  dodge(now: number) { this.counterUntil = now + COUNTER_MS; }

  kill(id: number, base: number, now: number, execution: boolean) {
    if (this.credited.has(id)) return;
    this.credited.add(id);
    this.expire(now);
    this.lastKill = now;
    this.chain++;
    this.bestChain = Math.max(this.bestChain, this.chain);
    this.parts.kills += base;
    this.parts.combo += base * (multiplier(this.chain) - 1);
    this.parts.skill += execution ? 50 : 0;
    if (now <= this.counterUntil) this.parts.skill += 30;
    this.counterUntil = -Infinity;
  }

  finish(stage: number) {
    if (this.clearAwarded) return;
    this.clearAwarded = true;
    this.parts.clear += stage * 100 + (this.clean ? 100 : 0);
  }
}
