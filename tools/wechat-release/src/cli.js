'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  ConfigError, TOOL_DIR, resolveConfig, assertNoPublishFlags,
  maskConfig, checkEnvironment, readJson,
} = require('./env');
const {
  computeLocalSizeReport, fromCiResult, formatText, writeReport,
} = require('./size-report');
const { auditPackage, formatText: formatAudit } = require('./audit-local');
const { dryRunPlan, preview, upload } = require('./ci');

const DEFAULT_BASELINE = path.join(TOOL_DIR, 'baseline-v0.9.0-rc.2.json');

function parseArgs(argv) {
  const flags = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i++; }
      else flags[key] = true;
    } else flags._.push(a);
  }
  return flags;
}

function need(flags, key, hint) {
  const v = flags[key];
  if (!v || v === true) throw new ConfigError(`${hint}：请传 --${key} <值>`);
  return v;
}

function projectDir(flags, cfg) {
  return flags.dir || (cfg && cfg.projectPath) || process.env.WX_PROJECT_PATH;
}

function outputJson(obj, asJson, textFn) {
  process.stdout.write((asJson ? JSON.stringify(obj, null, 2) : textFn(obj)) + '\n');
}

function runSelfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wxrel-selftest-'));
  try {
    fs.writeFileSync(path.join(tmp, 'game.json'), JSON.stringify({
      deviceOrientation: 'portrait',
      openDataContext: 'board',
      subpackages: [{ name: 'a', root: 'pkgA/' }, { name: 'b', root: 'pkgB/' }],
    }));
    fs.mkdirSync(path.join(tmp, 'pkgA'));
    fs.mkdirSync(path.join(tmp, 'pkgB'));
    fs.mkdirSync(path.join(tmp, 'board'));
    fs.writeFileSync(path.join(tmp, 'pkgA', 'f'), 'x'.repeat(1000));
    fs.writeFileSync(path.join(tmp, 'pkgB', 'f'), 'y'.repeat(2000));
    fs.writeFileSync(path.join(tmp, 'board', 'index.js'), 'z'.repeat(300));
    fs.writeFileSync(path.join(tmp, 'main.js'), 'm'.repeat(500));

    const r = computeLocalSizeReport(tmp);
    const assert = (cond, msg) => { if (!cond) throw new Error('self-test 失败: ' + msg); };
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => {
      const p = path.join(d, e.name);
      return s + (e.isDirectory() ? walk(p) : fs.statSync(p).size);
    }, 0);
    const expectedFull = walk(tmp);
    assert(r.full.bytes === expectedFull, `full=${r.full.bytes} expected=${expectedFull}`);
    assert(r.main.bytes === expectedFull - 3000, `main=${r.main.bytes}`);
    assert(r.subpackages.length === 2, 'sub count');
    assert(r.subpackages.find((s) => s.name === 'pkgA').bytes === 1000, 'pkgA size');
    assert(r.subpackages.find((s) => s.name === 'pkgB').bytes === 2000, 'pkgB size');
    assert(r.main.pass && r.full.pass && r.structure.pass, 'limits/structure');

    const ci = fromCiResult([
      { name: '__APP__', size: 3500000 },
      { name: 'assets/internal/', size: 686517 },
      { name: '__FULL__', size: 8442359 },
    ], { source: 'miniprogram-ci', label: 'self-test' }, DEFAULT_BASELINE);
    assert(ci.main.deltaBytes === 3500000 - 3476109, 'baseline delta main');
    assert(ci.full.pass === true, 'full under 30M');

    console.log('self-test PASS');
    console.log(JSON.stringify({
      local: { main: r.main.bytes, full: r.full.bytes, subs: r.subpackages.map((s) => s.bytes), overallPass: r.overallPass },
      ci: { mainDelta: ci.main.deltaBytes, fullPass: ci.full.pass },
    }, null, 2));
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = parseArgs(argv);
  const command = flags._[0] || 'help';
  assertNoPublishFlags(argv);

  if (command === 'help' || flags.help) {
    process.stdout.write(`用法: node src/cli.js <命令> [选项]

命令:
  check-env      检查 Node/npm/微信开发者工具 CLI/miniprogram-ci 可用性
  check-config   显示解析后的配置（掩码，不泄露私钥）并校验完整性
  size-report    本地目录口径的 subPackageInfo 报告 + 4M/30M 余量 + 基线增量
  audit-local    静态合规审计（game.json / project.config.json / 开放数据域 / 广告位）
  self-test      内置合成用例自检，输出样例 JSON
  preview        生成真机预览二维码（需 AppID + 私钥；--dry-run 仅打印计划）
  upload         上传体验版（需 AppID + 私钥 + 版本；--dry-run 仅打印计划）

通用选项:
  --dir <path>       微信构建产物目录（含 game.json）
  --config <path>    本地配置（默认 tools/wechat-release/config.local.json，不入库）
  --baseline <path>  基线 JSON（默认 baseline-v0.9.0-rc.2.json）
  --out <path>       报告输出 JSON 路径
  --json             stdout 输出 JSON 而非文本
  --dry-run          仅校验与打印计划，不调用微信接口、不需要真实凭证
  --version <v>      体验版版本号
  --desc <text>      备注
  --qrcode <path>    预览二维码输出路径
  --robot <n>        CI 机器人编号 1~30
  --quiet            静默进度
`);
    return 0;
  }

  if (command === 'check-env') {
    const env = checkEnvironment();
    outputJson(env, flags.json, (e) => [
      `Node: ${e.node}`,
      `npm: ${e.npm || '(不可用)'}`,
      `微信开发者工具 CLI: ${e.wechatCli || '(未找到)'}`,
      `miniprogram-ci: ${e.miniprogramCi || '(未安装)'}`,
      ...e.notes.map((n) => `  note: ${n}`),
      `结论: ${e.miniprogramCi ? 'CI 调用链就绪（仍需真实 AppID/密钥）' : 'CI 调用链未就绪，请先 npm install'}`,
    ].join('\n'));
    return 0;
  }

  const cfg = resolveConfig({
    configPath: flags.config,
    requireCredentials: false,
  });

  if (command === 'check-config') {
    let validation = '通过';
    let detail = '';
    try { resolveConfig({ configPath: flags.config, requireCredentials: true }); }
    catch (e) { validation = '未就绪'; detail = e.message; }
    const out = { masked: maskConfig(cfg), credentialCheck: validation, detail };
    outputJson(out, flags.json, (o) => [
      '解析后的配置（已掩码）:',
      JSON.stringify(o.masked, null, 2),
      `凭证校验: ${o.credentialCheck}`,
      o.detail ? o.detail : '',
    ].join('\n'));
    return 0;
  }

  if (command === 'size-report') {
    const dir = need(flags, 'dir', '请指定微信构建产物目录');
    const report = computeLocalSizeReport(path.resolve(dir), flags.baseline || DEFAULT_BASELINE);
    if (flags.out) writeReport(report, flags.out);
    outputJson({ ...report, outFile: flags.out || null }, flags.json ?? false, formatText);
    return report.overallPass ? 0 : 3;
  }

  if (command === 'audit-local') {
    const dir = need(flags, 'dir', '请指定微信构建产物目录');
    const report = computeLocalSizeReport(path.resolve(dir), flags.baseline || DEFAULT_BASELINE);
    const audit = auditPackage(path.resolve(dir), report);
    if (flags.out) writeReport(audit, flags.out);
    outputJson(audit, flags.json ?? false, formatAudit);
    return 0;
  }

  if (command === 'self-test') return runSelfTest();

  if (command === 'preview' || command === 'upload') {
    if (flags['dry-run']) {
      if (!cfg.projectPath && !flags.dir) {
        // dry-run 可不带凭证，但仍建议给出目录以顺带跑包体结构校验
        const plan = dryRunPlan(command, cfg, flags);
        plan.note += ' 未提供 --dir，跳过本地包体结构校验。';
        outputJson(plan, flags.json ?? false, (p) => JSON.stringify(p, null, 2));
        return 0;
      }
      const dir = path.resolve(projectDir(flags, cfg));
      const report = computeLocalSizeReport(dir, flags.baseline || DEFAULT_BASELINE);
      const plan = dryRunPlan(command, cfg, flags);
      plan.localSizeCheck = { main: report.main.mb, full: report.full.mb, overallPass: report.overallPass };
      outputJson(plan, flags.json ?? false, (p) => JSON.stringify(p, null, 2));
      return 0;
    }

    const strict = resolveConfig({ configPath: flags.config, requireCredentials: true });
    const dir = path.resolve(projectDir(flags, strict));
    const outFile = flags.out || path.join(process.cwd(), 'out', `${command}-report.json`);
    if (command === 'preview') {
      const { result, qrcode } = await preview(strict, { ...flags, desc: flags.desc || strict.uploadDesc });
      const report = fromCiResult(result.subPackageInfo, { source: 'miniprogram-ci', label: 'preview', projectPath: dir }, flags.baseline || DEFAULT_BASELINE);
      writeReport(report, outFile);
      process.stdout.write(formatText(report) + '\n');
      process.stdout.write(`预览二维码: ${qrcode}\n报告: ${outFile}\n`);
      process.stdout.write('注意: 开发版预览不触发审核/线上发布。\n');
      return report.overallPass ? 0 : 3;
    }
    const { result, version } = await upload(strict, {
      ...flags,
      version: flags.version || strict.uploadVersion,
      desc: flags.desc || strict.uploadDesc,
    });
    const report = fromCiResult(result.subPackageInfo, { source: 'miniprogram-ci', label: `upload@${version}`, projectPath: dir }, flags.baseline || DEFAULT_BASELINE);
    writeReport(report, outFile);
    process.stdout.write(formatText(report) + '\n');
    process.stdout.write(`体验版上传版本: ${version}\n报告: ${outFile}\n`);
    process.stdout.write('安全边界: 本次仅上传体验版；审核与线上发布必须在 MP 后台人工操作，本工具无任何发布接口。\n');
    return report.overallPass ? 0 : 3;
  }

  throw new ConfigError(`未知命令: ${command}。运行 node src/cli.js help 查看用法。`);
}

main().catch((e) => {
  const code = e instanceof ConfigError ? e.exitCode : 1;
  process.stderr.write(`[ERROR] ${e.message}\n`);
  if (process.env.WXREL_DEBUG) process.stderr.write(e.stack + '\n');
  process.exit(code);
});
