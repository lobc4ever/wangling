'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const TOOL_DIR = path.resolve(__dirname, '..');
const DEFAULT_CONFIG = path.join(TOOL_DIR, 'config.local.json');
const TOURIST_APPID = 'touristappid';
const APPID_RE = /^wx[0-9a-fA-F]{16}$/;
const PUBLISH_FLAGS = ['--release', '--publish', '--online', '--audit', '--submit', '--submit-audit'];

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
    this.exitCode = 1;
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new ConfigError(`无法解析 JSON 文件 ${file}: ${e.message}`);
  }
}

function firstDefined(...values) {
  for (const v of values) if (v !== undefined && v !== null && v !== '') return v;
  return undefined;
}

/**
 * Resolve configuration from CLI/env/local file. Env always wins.
 * No secret value is ever written to disk or printed in clear text.
 */
function resolveConfig(opts = {}) {
  const env = opts.env || process.env;
  const configPath = opts.configPath || DEFAULT_CONFIG;
  let local = {};
  if (fs.existsSync(configPath)) local = readJson(configPath);

  const appid = firstDefined(env.WX_APPID, local.appid);
  const privateKeyPath = firstDefined(env.WX_PRIVATE_KEY_PATH, local.privateKeyPath);
  const privateKey = firstDefined(env.WX_PRIVATE_KEY); // CI 注入私钥内容，仅内存使用
  const projectPath = firstDefined(env.WX_PROJECT_PATH, local.projectPath);
  const robot = Number(firstDefined(env.WX_CI_ROBOT, local.robot) || 1);
  const uploadVersion = firstDefined(env.WX_UPLOAD_VERSION, local.uploadVersion);
  const uploadDesc = firstDefined(env.WX_UPLOAD_DESC, local.uploadDesc);

  const cfg = {
    appid,
    privateKeyPath,
    privateKey,
    projectPath: projectPath ? path.resolve(projectPath) : undefined,
    robot,
    uploadVersion,
    uploadDesc,
    configPath,
    configFound: fs.existsSync(configPath),
  };

  if (opts.requireCredentials) validateCredentials(cfg);
  return cfg;
}

function validateCredentials(cfg) {
  if (!cfg.appid) {
    throw new ConfigError(
      '缺少微信 AppID。请设置环境变量 WX_APPID，或在 tools/wechat-release/config.local.json（已被 .gitignore 排除）中填写 appid。\n' +
      '禁止使用游客号提测：真实测试 AppID 需在微信公众平台注册「小游戏」账号并在「开发管理 → 开发设置」获取。'
    );
  }
  if (cfg.appid === TOURIST_APPID) {
    throw new ConfigError(`当前 AppID 为 ${TOURIST_APPID}（游客模式），无法真机预览/上传体验版。请换成真实小游戏测试 AppID。`);
  }
  if (!APPID_RE.test(cfg.appid)) {
    throw new ConfigError(`WX_APPID 格式不正确：${cfg.appid}。应为 wx + 16 位十六进制字符。`);
  }
  if (!cfg.privateKeyPath && !cfg.privateKey) {
    throw new ConfigError(
      '缺少上传私钥。请设置 WX_PRIVATE_KEY_PATH 指向仓库外的 .key 文件，或在 CI 中用 WX_PRIVATE_KEY 注入私钥内容（仅内存，不落盘）。\n' +
      '获取路径：微信公众平台 → 开发管理 → 开发设置 → 小程序代码上传密钥。'
    );
  }
  if (cfg.privateKeyPath) {
    const keyPath = path.resolve(cfg.privateKeyPath);
    if (!fs.existsSync(keyPath)) throw new ConfigError(`私钥文件不存在：${keyPath}`);
    const head = fs.readFileSync(keyPath, 'utf8').slice(0, 200);
    if (!/PRIVATE KEY/.test(head)) throw new ConfigError(`私钥文件格式异常（缺少 PRIVATE KEY 头）：${keyPath}`);
    cfg.privateKeyPath = keyPath;
    if (keyPath.startsWith(TOOL_DIR + path.sep)) {
      throw new ConfigError(`私钥文件位于工具目录内，存在误入库风险：${keyPath}。请把私钥放到仓库外（如 %USERPROFILE%/.wxkeys/）。`);
    }
  }
  if (!cfg.projectPath || !fs.existsSync(path.join(cfg.projectPath, 'game.json'))) {
    throw new ConfigError(`项目路径无效或缺少 game.json：${cfg.projectPath}。请用 --dir 或 WX_PROJECT_PATH 指定微信构建产物目录。`);
  }
  if (!Number.isInteger(cfg.robot) || cfg.robot < 1 || cfg.robot > 30) {
    throw new ConfigError(`WX_CI_ROBOT 必须是 1~30 的整数，当前为 ${cfg.robot}。`);
  }
}

/** Explicitly forbid anything that looks like an audit / production publish. */
function assertNoPublishFlags(argv) {
  const hit = argv.filter((a) => PUBLISH_FLAGS.includes(String(a).toLowerCase()));
  if (hit.length) {
    throw new ConfigError(
      `检测到禁止的参数：${hit.join(', ')}。本工具仅用于真机预览与体验版上传，不会也不得触发审核或线上发布。`
    );
  }
}

function maskConfig(cfg) {
  return {
    appid: cfg.appid || '(未配置)',
    privateKeyPath: cfg.privateKeyPath ? path.basename(cfg.privateKeyPath) + ' (已校验存在)' : cfg.privateKey ? '(CI 注入私钥内容，已隐藏)' : '(未配置)',
    projectPath: cfg.projectPath || '(未配置)',
    robot: cfg.robot,
    uploadVersion: cfg.uploadVersion || '(未配置)',
  };
}

function checkEnvironment() {
  const result = { node: process.version, npm: null, wechatCli: null, miniprogramCi: null, notes: [] };
  try {
    result.npm = execSync('npm --version', { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) { result.notes.push('npm 不可用（需确保 npm 在 PATH 中）'); }
  const cliCandidates = [
    'C:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat',
    'C:/Program Files/Tencent/微信web开发者工具/cli.bat',
  ];
  result.wechatCli = cliCandidates.find((p) => fs.existsSync(p)) || null;
  if (!result.wechatCli) result.notes.push('未找到微信开发者工具 CLI（cli.bat）——CI（miniprogram-ci）不依赖它，但 IDE 手动预览需要');
  try {
    result.miniprogramCi = require.resolve('miniprogram-ci');
  } catch (e) {
    result.miniprogramCi = null;
    result.notes.push('未安装 miniprogram-ci：请在 tools/wechat-release 下执行 npm install（仅开发依赖，不含任何密钥）');
  }
  return result;
}

module.exports = {
  ConfigError,
  TOOL_DIR,
  resolveConfig,
  validateCredentials,
  assertNoPublishFlags,
  maskConfig,
  checkEnvironment,
  readJson,
};
