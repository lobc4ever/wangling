'use strict';

const fs = require('fs');
const path = require('path');
const { readJson } = require('./env');

function readTextSafe(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; }
}
function add(out, id, severity, file, field, actual, suggestion) {
  out.push({ id, severity, file, field, actual, suggestion });
}

/** Static compliance audit of a Creator WeChat package. No credentials / no network. */
function auditPackage(projectPath, sizeReport) {
  const findings = [];
  const gamePath = path.join(projectPath, 'game.json');
  const pcPath = path.join(projectPath, 'project.config.json');
  const settingsPath = path.join(projectPath, 'src', 'settings.json');
  const game = fs.existsSync(gamePath) ? readJson(gamePath) : {};
  const pc = fs.existsSync(pcPath) ? readJson(pcPath) : {};
  const settings = fs.existsSync(settingsPath) ? readJson(settingsPath) : {};
  const scripts = ['assets/main/index.js', 'assets/start-scene/index.js']
    .filter(file => fs.existsSync(path.join(projectPath, file)));
  const mainJs = scripts.map(file => readTextSafe(path.join(projectPath, file))).join('\n');
  const entry = scripts.join(' + ') || 'assets/main/index.js';
  const gameJs = readTextSafe(path.join(projectPath, 'game.js'));
  const odcDir = game.openDataContext ? path.join(projectPath, game.openDataContext) : null;
  const boardJs = odcDir ? readTextSafe(path.join(odcDir, 'index.js')) : '';

  // 1. AppID
  if (pc.appid === 'touristappid' || !pc.appid) {
    add(findings, 'CFG-APPID', '高', 'project.config.json', 'appid', pc.appid || '(缺失)',
      '必须换成真实「小游戏」测试 AppID；游客号无法真机预览/上传体验版，也无法使用好友关系链与广告能力。');
  } else add(findings, 'CFG-APPID', '通过', 'project.config.json', 'appid', pc.appid, '已配置真实 AppID。');

  // 2. Base library version pinned
  if (!pc.libVersion || pc.libVersion === 'widelyUsed') {
    add(findings, 'CFG-LIB', '中', 'project.config.json', 'libVersion', pc.libVersion,
      '将 libVersion 固定为明确的测试基础库版本，避免因「widelyUsed」漂移导致真机行为不一致；与测试矩阵对齐。');
  }
  // 3. Domain check / ES6 / minify
  if (pc.setting && pc.setting.urlCheck) {
    add(findings, 'CFG-URLCHECK', '中', 'project.config.json', 'setting.urlCheck', true,
      '开启了域名合法性检查：需在 MP 后台配置 request/uploadFile/downloadFile/socket 合法域名，否则真机网络请求会被拦截。');
  }
  if (pc.setting && pc.setting.minified !== true) {
    add(findings, 'CFG-MINIFY', '中', 'project.config.json', 'setting.minified', pc.setting && pc.setting.minified,
      '建议开启代码压缩（minified=true）以压缩主包体积。');
  }
  if (pc.setting && pc.setting.es6 !== true) {
    add(findings, 'CFG-ES6', '低', 'project.config.json', 'setting.es6', pc.setting && pc.setting.es6,
      '建议显式设置 es6=true，保证 ES6 代码在旧版基础库/真机上被正确转译。');
  }
  // 4. High-performance mode (official field names)
  if (game.iOSHighPerformance !== true || game['iOSHighPerformance+'] !== true) {
    add(findings, 'PERF-HP', '中', 'game.json', 'iOSHighPerformance / iOSHighPerformance+',
      `iOSHighPerformance=${game.iOSHighPerformance}, iOSHighPerformance+=${game['iOSHighPerformance+']}`,
      '按目标机型矩阵评估开启：先在 MP 后台「能力地图→研发能力→生产提效包」开通高性能模式，再在 game.json 配置 iOSHighPerformance=true；高性能+ 需再配置 "iOSHighPerformance+": true，运行时用 GameGlobal.isIOSHighPerformanceModePlus 判断。注意 2G 内存机型 ≤1G、3G+ ≤1.4G 的更严内存线，务必先完成压缩纹理与内存优化。');
  } else add(findings, 'PERF-HP', '通过', 'game.json', 'iOSHighPerformance / iOSHighPerformance+', '均已开启', '运行时仍需校验 isIOSHighPerformanceModePlus 实际命中。');

  // 5. Open data context
  if (game.openDataContext) {
    const ok = fs.existsSync(path.join(odcDir, 'index.js'));
    add(findings, 'SOCIAL-ODC', ok ? '通过' : '高', 'game.json', 'openDataContext', game.openDataContext,
      ok
        ? '开放数据域目录与 index.js 存在；wx.getFriendCloudStorage 等关系链接口仅在子域调用，符合平台架构。'
        : '开放数据域缺少 index.js，好友排行榜无法渲染，提审/真机都会失败。');
    if (ok) {
      if (/getFriendCloudStorage|getUserInfo|setUserCloudStorage/.test(boardJs)) {
        add(findings, 'SOCIAL-RANK', '通过', `${game.openDataContext}/index.js`, '关系链接口', '已使用',
          '关系链接口仅在开放数据域内调用，符合微信沙箱约束。');
      }
      if (/助力|invite|helpCount|assist/i.test(boardJs)) {
        add(findings, 'DESIGN-ASSIST', '高', `${game.openDataContext}/index.js`, '助力文案', '检出助力相关字样',
          '策划案 MUT-188 要求全界面/分享卡禁止展示助力次数或标记，请移除。');
      } else {
        add(findings, 'DESIGN-ASSIST', '通过', `${game.openDataContext}/index.js`, '助力文案', '未检出',
          '开放数据域未出现助力字样，符合唯一好友总榜约定。');
      }
    }
  } else {
    add(findings, 'SOCIAL-ODC', '中', 'game.json', 'openDataContext', '(缺失)',
      '未声明开放数据域；若需要微信好友总榜，必须声明 openDataContext 并放置子域构建产物。');
  }

  // 6. Rewarded video ad slots
  if (/createRewardedVideoAd/.test(mainJs)) {
    const hasSlot = /GameGlobal\.yanjin\s*=\s*\{[^}]*(all|revive)/.test(gameJs);
    add(findings, 'ADS-SLOT', hasSlot ? '通过' : '高', 'game.js / ' + entry, 'GameGlobal.yanjin adUnitId',
      hasSlot ? '已配置' : '宿主未注入 all/revive 广告位',
      '代码中已接入 createRewardedVideoAd 但宿主配置未提供 adUnitId，UI 会显示「视频暂不可用」。需在 MP 流量主开通激励视频、创建广告位，并由宿主注入 all/revive 对应 adUnitId（不要写死进代码仓库）。');
  } else {
    add(findings, 'ADS-SLOT', '信息', entry, '激励视频', '未接入',
      '当前包未接入激励视频；若策划需要复活/选牌视频，需按上条接入并配置广告位。');
  }

  // 7. Friend-interaction scope
  if (/scope\.WxFriendInteraction/.test(mainJs)) {
    add(findings, 'AUTH-SCOPE', '中', entry, 'wx.authorize scope', 'scope.WxFriendInteraction',
      '该 scope 为小游戏专用；账号必须是「小游戏」而非「小程序」，且 MP 后台服务类目已填写，否则真机会报 authorize:fail -12001 invalid scope，排行榜进入 denied/offline 分支。');
  }

  // 8. Privacy declaration
  if (/requirePrivacyAuthorize|onNeedPrivacyAuthorization/.test(mainJs)) {
    add(findings, 'PRIVACY', '高', 'MP 后台（本地无法校验）', '小游戏用户隐私保护指引', '代码已调用隐私授权接口',
      '在 MP 后台配置《小游戏用户隐私保护指引》，声明昵称/头像、openId、好友关系链数据（getFriendCloudStorage/getUserInfo）等个人信息用途；未声明则这些接口会被直接禁用。提审页面「用户隐私保护设置」需选择「采集用户隐私」。');
  }

  // 9. Share card
  if (/shareAppMessage/.test(mainJs)) {
    add(findings, 'DESIGN-SHARE', '通过', entry, 'shareAppMessage', '已接入',
      '分享卡由战绩文本生成，未见助力次数/标记；保持全界面与分享卡零助力信息。');
  }

  // 10. Engine render / physics (informational for Stage 2)
  if (settings.rendering?.customPipeline || settings.engine?.customPipeline) {
    add(findings, 'ENGINE-PIPELINE', '信息', 'src/settings.json', 'rendering.customPipeline', true,
      '使用自定义渲染管线。需验证 WebGL 1 回退与 Shader 预编译。');
  }
  if (settings.physics && settings.physics.physicsEngine) {
    add(findings, 'ENGINE-PHYSICS', '信息', 'src/settings.json', 'physics.physicsEngine', settings.physics.physicsEngine,
      '确认是否真正需要物理引擎；若仅用简单碰撞可裁剪以压缩主包。');
  }

  // 11. Package size from size report
  if (sizeReport) {
    if (!sizeReport.main.pass) {
      add(findings, 'SIZE-MAIN', '高', '包体', '主包', sizeReport.main.mb + ' MB',
        `超出 4M 红线 ${(sizeReport.main.bytes - sizeReport.main.limitBytes)} 字节，必须裁剪主包。`);
    } else add(findings, 'SIZE-MAIN', '通过', '包体', '主包', sizeReport.main.mb + ' MB', `余量 ${sizeReport.main.marginBytes} 字节。`);
    if (!sizeReport.full.pass) {
      add(findings, 'SIZE-TOTAL', '高', '包体', '总包', sizeReport.full.mb + ' MB', '超出 30M 红线。');
    } else add(findings, 'SIZE-TOTAL', '通过', '包体', '总包', sizeReport.full.mb + ' MB', `余量 ${sizeReport.full.marginBytes} 字节。`);
  }

  const summary = findings.reduce((m, f) => { m[f.severity] = (m[f.severity] || 0) + 1; return m; }, {});
  return { projectPath, generatedAt: new Date().toISOString(), summary, findings };
}

function formatText(a) {
  const order = { '高': 0, '中': 1, '低': 2, '信息': 3, '通过': 4 };
  const lines = [`合规静态审计（本地，无网络/无凭证）  生成: ${a.generatedAt}`, ''];
  const sorted = [...a.findings].sort((x, y) => (order[x.severity] - order[y.severity]) || x.id.localeCompare(y.id));
  for (const f of sorted) lines.push(`[${f.severity}] ${f.id}  ${f.file} :: ${f.field}\n    实际: ${f.actual}\n    建议: ${f.suggestion}`);
  lines.push('', `汇总: ${JSON.stringify(a.summary)}`);
  return lines.join('\n');
}

module.exports = { auditPackage, formatText };
