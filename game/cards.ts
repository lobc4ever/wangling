export const CARDS = {
  return: { name: '回锋', values: [30, 40, 50, 60, 70], describe: (n: number) => '划出弦月后折返 · ' + n + '% 基础伤害' },
  fracture: { name: '裂阵', values: [35, 45, 55, 65, 75], describe: (n: number) => '蓄满松手射出裂波 · ' + n + '% 基础伤害' },
  shadow: { name: '留影', values: [12, 16, 20, 24, 28], describe: (n: number) => '双点翻滚留下墨影 · ' + n + ' 点伤害' },
  echo: { name: '余震', values: [20, 25, 30, 35, 40], describe: (n: number) => '震域原地再震 · ' + n + '% 基础伤害' },
  sigil: { name: '破甲符', values: [8, 11, 14, 17, 20], describe: (n: number) => '普攻第三刀挂裂痕 · 受伤 +' + n + '%' },
  drum: { name: '战鼓', values: [3, 4, 5, 6, 7], describe: (n: number) => '单招三杀 · 额外回 ' + n + ' 怒' },
  lantern: { name: '引魂灯', values: [1.2, 1.4, 1.6, 1.8, 2], describe: (n: number) => '点斩牵引骨卒 · 范围 ×' + n },
  armor: { name: '铁衣', values: [3, 5, 7, 9, 11], describe: (n: number) => '完美翻滚后获得 ' + n + ' 点盾' },
} as const;

export const ORDERS = {
  wide: { name: '展弦令', detail: '下一关弦月半径 4.32 米' },
  perfect: { name: '从容令', detail: '下一关完美翻滚窗口 0.22 秒' },
  shield: { name: '先阵令', detail: '下一关开场获得 12 点盾' },
} as const;

export type Card = keyof typeof CARDS;
export type Order = keyof typeof ORDERS;
export type Ranks = Record<Card, number>;
export type Pick = Readonly<{ kind: 'card'; id: Card; rank: number } | { kind: 'order'; id: Order }>;
export type Random = () => number;
export const CARD_IDS = Object.keys(CARDS) as Card[];
const ORDER_IDS = Object.keys(ORDERS) as Order[];

export const PAIRS = [
  { active: 'return', partner: 'sigil', name: '合刃', hint: '折返击中裂痕，向其身后出穿透刀气' },
  { active: 'fracture', partner: 'drum', name: '擂鼓破阵', hint: '裂波三杀，僵直精英或延长首领收招' },
  { active: 'shadow', partner: 'lantern', name: '灯下伏兵', hint: '斩杀聚怪后两秒内翻滚，墨影扫两次' },
  { active: 'echo', partner: 'armor', name: '镇关', hint: '带铁衣盾开震域，余震扩大至七米' },
] as const;

export const emptyRanks = (): Ranks => ({
  return: 0, fracture: 0, shadow: 0, echo: 0, sigil: 0, drum: 0, lantern: 0, armor: 0,
});
export const cardValue = (ranks: Readonly<Ranks>, id: Card) => CARDS[id].values[ranks[id] - 1] ?? 0;
export const linked = (ranks: Readonly<Ranks>, pair: typeof PAIRS[number]) =>
  ranks[pair.active] >= 3 && ranks[pair.partner] >= 2;

export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export class Draft {
  private stars = emptyRanks();
  private misses = [0, 0, 0, 0];
  private offers = 0;
  private locked: readonly Pick[] | null = null;
  private orders: readonly Order[] = [];

  private readonly random: Random;

  constructor(random: Random = Math.random) { this.random = random; }

  get ranks(): Readonly<Ranks> { return this.stars; }
  get options() { return this.locked; }
  get nextOrders() { return this.orders; }

  snapshot() {
    return { stars: this.stars, misses: this.misses, offers: this.offers, locked: this.locked, orders: this.orders };
  }

  restore(data: ReturnType<Draft['snapshot']>) {
    if (CARD_IDS.some(id => !Number.isInteger(data.stars[id]) || data.stars[id] < 0 || data.stars[id] > 5) ||
        (data.locked && (data.locked.length !== 3 || data.locked.some(pick => pick.kind === 'card'
          ? pick.rank !== data.stars[pick.id] + 1 : !ORDER_IDS.includes(pick.id))))) throw Error('牌面不匹配');
    this.stars = Object.freeze(data.stars);
    this.misses = data.misses;
    this.offers = data.offers;
    this.locked = data.locked && Object.freeze(data.locked.map(pick => Object.freeze(pick)));
    this.orders = Object.freeze(data.orders);
  }

  open(): readonly Pick[] {
    if (this.locked) return this.locked;
    const available = CARD_IDS.filter(id => this.stars[id] < 5);
    const chosen: Card[] = [];
    const select = (preferred: readonly Card[]) => {
      const rest = available.filter(id => !chosen.includes(id));
      const pool = rest.filter(id => preferred.includes(id));
      const candidates = pool.length ? pool : rest;
      if (candidates.length) chosen.push(candidates[Math.floor(this.random() * candidates.length)]);
    };

    if (this.offers === 0) {
      select(PAIRS.map(pair => pair.active));
      select(PAIRS.map(pair => pair.partner));
    } else {
      select(available.filter(id => this.stars[id]));
      select(available.filter(id => !this.stars[id]));
    }
    const eligible = PAIRS.map((pair, index) => ({ ...pair, index }))
      .filter(pair => this.stars[pair.active] > 0 && this.stars[pair.partner] < 2 && this.misses[pair.index] >= 2)
      .sort((a, b) => this.stars[b.active] - this.stars[a.active] ||
        this.misses[b.index] - this.misses[a.index] || a.index - b.index);
    const priority = eligible.find(pair => !chosen.includes(pair.partner));
    if (priority) chosen.push(priority.partner);
    else select(available);
    PAIRS.forEach(({ active, partner }, i) => {
      this.misses[i] = !this.stars[active] || this.stars[partner] >= 2 || chosen.includes(partner) ? 0 : this.misses[i] + 1;
    });
    this.offers++;

    const picks: Pick[] = chosen.map(id => Object.freeze({ kind: 'card', id, rank: this.stars[id] + 1 }));
    const orders = [...ORDER_IDS];
    while (picks.length < 3) {
      const [id] = orders.splice(Math.floor(this.random() * orders.length), 1);
      picks.push(Object.freeze({ kind: 'order', id }));
    }
    this.locked = Object.freeze(picks);
    return this.locked;
  }

  claim(offer: readonly Pick[], index: number | 'all') {
    if (this.locked !== offer) return false;
    const picks = index === 'all' ? offer : [offer[index]];
    if (!picks[0]) return false;
    const ranks = { ...this.stars };
    const orders: Order[] = [];
    for (const pick of picks) {
      if (pick.kind === 'card') ranks[pick.id] = pick.rank;
      else orders.push(pick.id);
    }
    this.stars = Object.freeze(ranks);
    this.orders = Object.freeze(orders);
    this.locked = null;
    return true;
  }
}
