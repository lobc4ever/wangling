// This module is shared by the open data context and offline play. No battle or reward data crosses domains.
export interface RecordScore { id: string; total: number; cleared: number }
export interface PlayerScore { user: string; name: string; avatar?: string; best: RecordScore }
export type Row = PlayerScore & { rank: number };
export const SCORE_KEY = 'yanjin_best_v1';
export const BOARD = { x: 22, y: 144, w: 316, h: 320 };
export const PAGE_SIZE = 5;
export function validScore(value: unknown): value is RecordScore {
  const r = value as RecordScore;
  return !!r && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 80 &&
    Number.isSafeInteger(r.total) && r.total >= 0 && Number.isSafeInteger(r.cleared) && r.cleared >= 0;
}
export function scoreOf({ id, total, cleared }: RecordScore) { return { id, total, cleared }; }
export function compare(a: RecordScore, b: RecordScore) { return b.total - a.total || b.cleared - a.cleared; }
export function merge(old: RecordScore | null, next: RecordScore | null) {
  if (!next || !validScore(next) || old?.id === next.id) return old;
  return !old || compare(next, old) < 0 ? scoreOf(next) : old;
}
export function standings(players: readonly PlayerScore[]): Row[] {
  const unique = new Map<string, PlayerScore>();
  for (const player of players) {
    if (!player.user || !validScore(player.best)) continue;
    const old = unique.get(player.user);
    if (!old || merge(old.best, player.best) !== old.best) {
      unique.set(player.user, { user: player.user, name: player.name, avatar: player.avatar, best: scoreOf(player.best) });
    }
  }
  const sorted = Array.from(unique.values()).sort((a, b) => compare(a.best, b.best));
  let rank = 0;
  return sorted.map((p, i) => {
    if (!i || compare(p.best, sorted[i - 1].best)) rank = i + 1;
    return { ...p, rank };
  });
}
export function gap(best: RecordScore, higher: RecordScore) {
  return higher.total === best.total ? '同分 · 相差 ' + (higher.cleared - best.cleared) + ' 关'
    : '相差 ' + (higher.total - best.total) + ' 分';
}
export function pageOf(rows: Row[], user: string, page: number) {
  const own = rows.find(row => row.user === user);
  const rest = rows.filter(row => row.user !== user);
  const pages = Math.max(1, Math.ceil(rest.length / PAGE_SIZE));
  const index = Math.min(pages - 1, Math.max(0, page));
  const ahead = own && own.rank > 1 ? rows[own.rank - 2] : undefined;
  return { own, friends: rest.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE),
    tip: ahead ? '距上一名' + gap(own!.best, ahead.best) : own ? (rest.length ? '已在榜首' : '个人最佳') : '完成一局即可上榜',
    index, pages };
}
