'use strict';

const fs = require('fs');
const path = require('path');
const { ConfigError } = require('./env');

function requireCi() {
  try {
    return require('miniprogram-ci');
  } catch (e) {
    throw new ConfigError(
      '未安装 miniprogram-ci。请在 tools/wechat-release 目录执行：npm install\n' +
      '（package.json 仅声明开发依赖，不含任何 AppID 私钥或真实账号信息。）'
    );
  }
}

function buildProject(ci, cfg) {
  return new ci.Project({
    appid: cfg.appid,
    type: 'miniGame',
    projectPath: cfg.projectPath,
    privateKeyPath: cfg.privateKeyPath,
    privateKey: cfg.privateKey,
    ignores: ['node_modules/**/*', 'tools/wechat-release/**/*', '**/*.key', '**/*.pem', '**/*.log'],
  });
}

function compileSetting() {
  return { es6: true, minify: true, minified: true, enhance: true };
}

function dryRunPlan(command, cfg, opts) {
  return {
    mode: 'dry-run',
    action: command,
    risk: '仅体验版/开发版，绝无审核或线上发布接口调用',
    resolved: {
      appid: cfg.appid || '(未提供)',
      privateKey: cfg.privateKeyPath ? path.basename(cfg.privateKeyPath) : cfg.privateKey ? '(CI 注入，已隐藏)' : '(未提供)',
      projectPath: cfg.projectPath || '(未提供)',
      robot: cfg.robot,
      ...(command === 'preview'
        ? { desc: opts.desc || '(未指定)', qrcodeOutputDest: opts.qrcode || '(未指定)', qrcodeFormat: 'image', bigPackageSizeSupport: true }
        : { version: opts.version || cfg.uploadVersion || '(未提供)', desc: opts.desc || cfg.uploadDesc || '(未指定)' }),
      setting: compileSetting(),
    },
    note: '真实执行需先满足：有效测试 AppID + 体验成员权限 + 代码上传密钥 + 已配置 CI 机器人（微信公众平台 → 开发管理 → CI 机器人）。',
  };
}

async function preview(cfg, opts) {
  const ci = requireCi();
  const project = buildProject(ci, cfg);
  const qrcode = path.resolve(opts.qrcode || path.join(process.cwd(), 'qrcode-preview.png'));
  fs.mkdirSync(path.dirname(qrcode), { recursive: true });
  const result = await ci.preview({
    project,
    desc: opts.desc || 'Yanjin dry preview',
    setting: compileSetting(),
    robot: cfg.robot,
    qrcodeFormat: 'image',
    qrcodeOutputDest: qrcode,
    bigPackageSizeSupport: true,
    onProgressUpdate: opts.quiet ? undefined : (msg) => process.stderr.write(`[preview] ${typeof msg === 'string' ? msg : JSON.stringify(msg)}\n`),
  });
  return { result, qrcode };
}

async function upload(cfg, opts) {
  const ci = requireCi();
  const version = opts.version || cfg.uploadVersion;
  if (!version) throw new ConfigError('上传体验版缺少版本号：请设置 WX_UPLOAD_VERSION 或传 --version。');
  const project = buildProject(ci, cfg);
  const result = await ci.upload({
    project,
    version,
    desc: opts.desc || cfg.uploadDesc || 'Yanjin experience build',
    setting: compileSetting(),
    robot: cfg.robot,
    onProgressUpdate: opts.quiet ? undefined : (msg) => process.stderr.write(`[upload] ${typeof msg === 'string' ? msg : JSON.stringify(msg)}\n`),
  });
  return { result, version };
}

module.exports = { requireCi, buildProject, compileSetting, dryRunPlan, preview, upload };
