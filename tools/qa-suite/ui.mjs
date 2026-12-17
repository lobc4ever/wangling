import assert from 'node:assert/strict';

export async function checkUi({ Journey, Book, wechatHost, playStep }) {
  const shareCard = [];
  const sharePayloads = [];
  const host = wechatHost({
    getStorageSync: () => '', setStorageSync() {},
    createCanvas: () => ({
      getContext: () => ({ fillRect() {}, fillText: value => shareCard.push(value) }),
      toTempFilePathSync: () => 'test-card',
    }),
    shareAppMessage: payload => sharePayloads.push(payload),
  });
  const boardCalls = [];
  host.authorize = async () => 'allowed';
  host.sync = (best, show, page) => boardCalls.push({ best, show, page });
  const journey = new Journey(host, {}, undefined, 199);
  const book = new Book(journey);
  const screens = [];
  const countBoard = name => {
    const labels = [];
    book.paint({ text: value => labels.push(value), rect() {}, path() {}, polygon() {} });
    assert.ok(labels.length, 'No rendered labels: ' + name);
    assert.doesNotMatch(labels.join(''), /助[\s　]*力|assist\s*(count|times)/iu, name);
    screens.push(name);
    return labels.filter(label => label === '总榜').length;
  };
  assert.equal(countBoard('hall'), 1);
  journey.action('rank');
  await Promise.resolve();
  assert.equal(journey.screen, 'rank');
  countBoard('friend-board');
  assert.equal(boardCalls.filter(call => call.show).length, 1);
  journey.action('back');
  journey.action('settings');
  countBoard('settings');
  journey.action('back');
  journey.action('collection');
  countBoard('collection');
  journey.action('back');
  journey.action('primary');
  countBoard('battle');
  journey.action('pause');
  countBoard('pause');
  journey.action('guide');
  countBoard('guide');
  journey.action('back');
  journey.action('primary');
  if (journey.run.battle.phase === 'countdown') {
    countBoard('resume-countdown');
    for (let i = 0; i < 30; i++) journey.update(100);
  }
  const battle = journey.run.battle;
  while (battle.phase === 'battle' && battle.ms < 165_000) {
    playStep(battle);
    journey.update(20);
  }
  assert.equal(battle.phase, 'won');
  countBoard('draft');
  journey.action('pick1');
  journey.action('primary');
  const next = journey.run.battle;
  next.health = 1;
  const foe = next.enemies[0];
  foe.pos = { ...next.player };
  foe.warning = { pos: foe.pos, start: next.ms, impact: next.ms + 10, radius: 2 };
  journey.update(10);
  assert.equal(next.phase, 'lost');
  countBoard('downed');
  journey.action('settle');
  assert.ok(journey.run.summary);
  assert.equal(countBoard('result'), 1);
  journey.action('share');
  assert.equal(journey.screen, 'share');
  countBoard('share');
  journey.action('send');
  assert.equal(sharePayloads.length, 1);
  const [card] = sharePayloads;
  assert.deepEqual(Object.keys(card).sort(), ['imageUrl', 'title']);
  assert.deepEqual(shareCard, journey.shareText.split(' · '));
  assert.doesNotMatch([card.title, ...shareCard].join(''), /助[\s　]*力|assist\s*(count|times)/iu);
  return { screens, shareCardTextFields: shareCard.length, hallAndResultBoardButtons: 1, friendBoardOpenCalls: 1 };
}
