import test from 'node:test';
import assert from 'node:assert/strict';
import { openBoard } from '../wechat/board.ts';
import { wechatHost } from '../game/platform.ts';
import { SCORE_KEY } from '../game/standings.ts';
import { Journey } from '../game/journey.ts';
import type { RecordScore } from '../game/standings.ts';
import type { Wechat } from '../game/platform.ts';

test('WeChat video requires an explicit completed close and releases every ad instance', async () => {
  let close: (v?: { isEnded?: boolean }) => void, fail: () => void;
  let freed = 0, shown = 0, reject = false;
  const host = wechatHost({
    getStorageSync: () => '', setStorageSync: () => {},
    createRewardedVideoAd: args => {
      assert.equal(args.multiton, true);
      let ownClose: typeof close, ownFail: typeof fail;
      return {
        onClose: fn => ownClose = close = fn, offClose: fn => assert.equal(fn, ownClose),
        onError: fn => ownFail = fail = fn, offError: fn => assert.equal(fn, ownFail),
        show: async () => { shown++; }, load: async () => { if (reject) throw Error(); },
        destroy: () => { freed++; },
      };
    },
  }, { all: 'test', revive: 'test' });
  const events: string[] = [];
  const watch = () => host.video!('all', result => events.push(result));
  watch(); await Promise.resolve(); close!(); close!({ isEnded: true });
  watch(); close!({ isEnded: false });
  watch(); fail!(); close!({ isEnded: true });
  watch(); const late = close!; const stop = watch(); stop(); close!({ isEnded: true }); late({ isEnded: true });
  reject = true; watch();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['cancel', 'cancel', 'failed', 'complete', 'failed']);
  assert.equal(shown, 1);
  assert.equal(freed, 6);
});

test('no authorization on free play, denied scope stays local, late consent cannot reopen a closed board', async () => {
  let calls = 0, data = '';
  const messages: object[] = [];
  const api: Wechat = {
    getStorageSync: () => data, setStorageSync: (_, d) => { data = d; },
    authorize: args => {
      assert.equal(args.scope, 'scope.WxFriendInteraction');
      if (++calls === 1) args.fail(); else args.success();
    },
    getOpenDataContext: () => ({ canvas: {} as HTMLCanvasElement, postMessage: data => messages.push(data) }),
  };
  const j = new Journey(wechatHost(api, { board: true }));
  j.action('primary'); j.action('pause'); j.action('settle');
  assert.equal(calls, 0);
  j.action('rank'); await Promise.resolve();
  assert.equal(j.access, 'denied');
  assert.equal(messages.length, 0);
  j.action('retry'); j.action('back'); await Promise.resolve();
  assert.equal(j.shared, false);
  j.action('rank'); await Promise.resolve();
  assert.equal(j.shared, true);
  assert.deepEqual(messages, [{ type: 'yanjin', best: j.best, show: true, page: 0 }]);
  assert.deepEqual(Object.keys(j.best!).sort(), ['cleared','id','total']);
  j.action('back'); j.online();
  assert.equal(messages.length, 2);
});

test('open data domain merges offline results, publishes only strict improvements, skips duplicate users and draws a pinned tie', async () => {
  let handler: Function;
  const labels: string[] = [];
  let online = false, writes = 0;
  let cloud: RecordScore = { id: 'old', total: 8200, cleared: 4 };
  const value = (best: RecordScore) => [{ key: SCORE_KEY, value: JSON.stringify(best) }];
  const canvas = { width: 632, height: 640, getContext: () => ({
    setTransform() {}, fillRect() {}, fillText: (label: string) => labels.push(label),
  }) } as unknown as HTMLCanvasElement;
  openBoard({
    onMessage: fn => handler = fn,
    getSharedCanvas: () => canvas,
    createImage() { throw Error(); },
    getUserCloudStorage: args => online ? args.success({ KVDataList: value(cloud) }) : args.fail(),
    setUserCloudStorage: args => { cloud = JSON.parse(args.KVDataList[0].value); writes++; args.success({}); },
    getUserInfo: args => args.success({ data: [{ openId: 'self', avatarUrl: '' }] }),
    getFriendCloudStorage: args => args.success({ data: ['a','a','b','self'].map(openid => ({
      openid, nickname: openid, avatarUrl: '', KVDataList: value({ id: openid, total: 28000, cleared: 12 }),
    })) }),
  });
  const send = (best: RecordScore) => handler({ type: 'yanjin', best, show: true, page: 0 });
  const mine = { id: 'run', total: 28000, cleared: 11 };
  await send(mine);
  assert.equal(writes, 0);
  assert.ok(labels.some(label => label.includes('暂不可用')));
  online = true;
  labels.length = 0;
  await send(mine);
  assert.deepEqual(cloud, mine);
  assert.equal(labels.filter(l => l === 'a').length, 2); // initial and nickname
  assert.ok(labels.includes('3'));
  assert.ok(labels.some(l => l.includes('相差 1 关')));
  await send(mine);
  await send({ id: 'worse', total: 27000, cleared: 17 });
  assert.equal(writes, 1);
  await Promise.all([send({ ...mine, id: 'better', cleared: 12 }), send(mine)]);
  assert.equal(writes, 2);
  assert.equal(cloud.cleared, 12);
  cloud = { id: 'remote', total: 38000, cleared: 13 };
  await send(mine);
  assert.equal(writes, 2);
  assert.ok(labels.includes('38000'));
});

test('share renders a separate card using only explicit public fields', () => {
  const lines: string[] = [];
  let sent: unknown;
  const host = wechatHost({
    getStorageSync: () => '', setStorageSync() {},
    createCanvas: () => ({ getContext: () => ({ fillRect() {}, fillText: (s: string) => lines.push(s) }),
      toTempFilePathSync: () => 'card' }) as any,
    shareAppMessage: data => { sent = data; },
  });
  const j = new Journey(host);
  j.action('primary'); j.action('pause'); j.action('settle'); j.action('share');
  assert.equal(sent, undefined);
  j.action('send');
  assert.deepEqual(sent, { title: j.shareText, imageUrl: 'card' });
  assert.deepEqual(lines, ['0 分', '已清 0 关', '最高 0 连', '暂无联动']);
});
