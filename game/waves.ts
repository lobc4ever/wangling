export const MINIMUM_MS = 60_000;
export const TARGET_MS = 65_000;
export const LIVE_LIMIT = 24;
export const TROOP_COUNT = 66;

export interface Arrival {
  id: number;
  due: number;
  route: number;
  lane: number;
  hp: number;
}

export function courtyardArrivals(): Arrival[] {
  const arrivals: Arrival[] = [];
  function addSquad(due: number, size: number, route: number, firstInBatch: number) {
    for (let lane = 0; lane < size; lane++) {
      const id = arrivals.length + 1;
      const armored = id > 3 && (firstInBatch + lane + 1) % 3 === 0;
      arrivals.push({ id, due, route, lane, hp: armored ? 24 : 13 });
    }
  }

  [22, 22, 16].forEach((size, route) => {
    let count = 0;
    for (let squad = 0; squad < 10; squad++) {
      const n = Math.floor(size / 10) + (squad < size % 10 ? 1 : 0);
      addSquad(route * 20_000 + squad * 2_000, n, route, count);
      count += n;
    }
  });
  addSquad(MINIMUM_MS, 6, 3, 16);
  return arrivals;
}
