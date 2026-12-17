'use strict';

const fs = require('fs');
const path = require('path');
const { readJson } = require('./env');

const MAIN_LIMIT = 4 * 1024 * 1024;   // 主包 ≤ 4M
const TOTAL_LIMIT = 30 * 1024 * 1024; // 本地全部分包总计 ≤ 30M
const SUB_LIMIT = 4 * 1024 * 1024;    // 单个分包 ≤ 4M

const APP = '__APP__';
const FULL = '__FULL__';

function normalizeRoot(root) {
  return String(root || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function walkFiles(dir) {
  const out = [];
  function walk(cur, relPrefix) {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const abs = path.join(cur, ent.name);
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walk(abs, rel);
      else if (ent.isFile()) out.push({ rel, bytes: fs.statSync(abs).size });
    }
  }
  walk(dir, '');
  return out;
}

function loadBaseline(baselinePath) {
  if (!baselinePath || !fs.existsSync(baselinePath)) return null;
  const doc = readJson(baselinePath);
  const map = new Map();
  for (const e of doc.subPackageInfo || []) map.set(normalizeRoot(e.name), e.size);
  return { label: doc.label || path.basename(baselinePath), entries: map };
}

function buildReport(entries, meta, baselinePath) {
  const baseline = loadBaseline(baselinePath);
  const byName = new Map(entries.map((e) => [normalizeRoot(e.name), e.size]));
  const app = byName.get(APP) || 0;
  const full = byName.get(FULL) || entries.reduce((s, e) => s + e.size, 0);
  const subs = entries.filter((e) => normalizeRoot(e.name) !== APP && normalizeRoot(e.name) !== FULL);

  const sizeOf = (name) => byName.get(normalizeRoot(name)) || 0;
  const mk = (name, bytes, limit) => {
    const b = baseline ? baseline.entries.get(normalizeRoot(name)) : undefined;
    const delta = b === undefined ? null : bytes - b;
    return {
      name,
      bytes,
      unit: 'byte',
      mb: Number((bytes / 1e6).toFixed(3)),
      mib: Number((bytes / 1024 / 1024).toFixed(3)),
      limitBytes: limit,
      marginBytes: limit === null ? null : limit - bytes,
      pass: limit === null ? null : bytes <= limit,
      baselineBytes: b === undefined ? null : b,
      deltaBytes: delta,
      deltaPercent: delta === null || !b ? null : Number(((delta / b) * 100).toFixed(2)),
    };
  };

  const report = {
    generatedAt: new Date().toISOString(),
    source: meta.source,
    label: meta.label || null,
    projectPath: meta.projectPath || null,
    limits: { mainBytes: MAIN_LIMIT, totalBytes: TOTAL_LIMIT, singleSubpackageBytes: SUB_LIMIT },
    baseline: baseline ? { label: baseline.label, file: baselinePath } : null,
    main: mk(APP, app, MAIN_LIMIT),
    full: mk(FULL, full, TOTAL_LIMIT),
    subpackages: subs.map((e) => mk(e.name, e.size, SUB_LIMIT)),
    structure: meta.structure || { pass: true, issues: [] },
    notes: meta.notes || [],
  };
  report.overallPass =
    report.main.pass &&
    report.full.pass &&
    report.subpackages.every((s) => s.pass) &&
    report.structure.pass;
  return report;
}

/** Local, no-credential mode: derive subPackageInfo from the extracted WeChat package directory. */
function computeLocalSizeReport(projectPath, baselinePath) {
  if (!projectPath || !fs.existsSync(projectPath)) throw new Error(`项目目录不存在：${projectPath}`);
  const gameJsonPath = path.join(projectPath, 'game.json');
  const projectConfigPath = path.join(projectPath, 'project.config.json');
  if (!fs.existsSync(gameJsonPath)) throw new Error(`缺少 game.json：${gameJsonPath}`);

  const gameJson = readJson(gameJsonPath);
  const projectConfig = fs.existsSync(projectConfigPath) ? readJson(projectConfigPath) : {};
  const declaredSubs = Array.isArray(gameJson.subpackages) ? gameJson.subpackages : [];
  const files = walkFiles(projectPath);
  const totalBytes = files.reduce((s, f) => s + f.bytes, 0);

  const structure = { pass: true, issues: [], checked: { declaredSubpackages: declaredSubs.length } };
  const roots = declaredSubs.map((s) => normalizeRoot(s.root));
  const used = new Set();
  const subSizes = new Map(roots.map((r) => [r, 0]));

  for (const f of files) {
    let owner = null;
    for (const r of roots) {
      if (r && (f.rel === r || f.rel.startsWith(r + '/'))) {
        if (!owner || r.length > owner.length) owner = r;
      }
    }
    if (owner) { subSizes.set(owner, subSizes.get(owner) + f.bytes); used.add(owner); }
  }

  for (const s of declaredSubs) {
    const r = normalizeRoot(s.root);
    if (!r || !fs.existsSync(path.join(projectPath, r))) {
      structure.pass = false;
      structure.issues.push({ level: 'error', msg: `game.json 声明的分包目录不存在：${s.root}` });
    } else if (!used.has(r)) {
      structure.pass = false;
      structure.issues.push({ level: 'error', msg: `分包目录为空或无文件归属：${s.root}` });
    }
    if (!s.name) structure.issues.push({ level: 'warn', msg: `分包缺少 name 字段：${JSON.stringify(s)}` });
  }

  const odc = gameJson.openDataContext;
  if (odc) {
    const odcDir = path.join(projectPath, normalizeRoot(odc));
    if (!fs.existsSync(path.join(odcDir, 'index.js'))) {
      structure.pass = false;
      structure.issues.push({ level: 'error', msg: `开放数据域缺少 index.js：${odc}` });
    }
  }

  const subSum = [...subSizes.values()].reduce((a, b) => a + b, 0);
  const appBytes = totalBytes - subSum;
  const entries = declaredSubs.map((s) => ({ name: normalizeRoot(s.root), size: subSizes.get(normalizeRoot(s.root)) || 0 }));
  entries.push({ name: APP, size: appBytes }, { name: FULL, size: totalBytes });

  const notes = [];
  if ((projectConfig.appid || '') === 'touristappid') {
    notes.push('project.config.json 仍为 touristappid：仅本地结构校验可用，真机预览/上传必须换成真实小游戏 AppID。');
  }
  notes.push('本地口径：按文件字节累计；官方口径以后续 preview/upload 返回的 subPackageInfo 为准，二者可能因编译过滤而有差异。');

  return buildReport(entries, {
    source: 'local-dir',
    label: 'Local directory (pre-upload)',
    projectPath,
    structure,
    notes,
  }, baselinePath);
}

/** Official mode: normalize miniprogram-ci preview/upload result. */
function fromCiResult(subPackageInfo, meta, baselinePath) {
  if (!Array.isArray(subPackageInfo) || !subPackageInfo.length) throw new Error('miniprogram-ci 未返回 subPackageInfo，无法生成官方口径包体报告。');
  return buildReport(subPackageInfo.map((e) => ({ name: e.name, size: e.size })), {
    source: 'miniprogram-ci',
    label: meta.label,
    projectPath: meta.projectPath,
  }, baselinePath);
}

function formatText(r) {
  const mb = (n) => n === null || n === undefined ? '-' : (n / 1e6).toFixed(2) + ' MB';
  const sign = (n) => n === null || n === undefined ? '-' : (n > 0 ? '+' : '') + mb(n);
  const pct = (n) => n === null || n === undefined ? '-' : (n > 0 ? '+' : '') + n + '%';
  const lines = [];
  lines.push(`来源: ${r.source}   生成: ${r.generatedAt}`);
  lines.push(`基线: ${r.baseline ? r.baseline.label : '无'}`);
  lines.push('');
  lines.push(`${'包'.padEnd(32)}${'大小'.padStart(11)}${'红线'.padStart(11)}${'余量'.padStart(11)}${'较基线'.padStart(12)}  状态`);
  lines.push('-'.repeat(92));
  const row = (label, x) => lines.push(
    label.padEnd(32) + mb(x.bytes).padStart(11) + mb(x.limitBytes).padStart(11) +
    mb(x.marginBytes).padStart(11) + (sign(x.deltaBytes) + ' ' + pct(x.deltaPercent)).padStart(12) +
    '  ' + (x.pass === null ? '-' : x.pass ? 'OK' : '超限')
  );
  row(`主包 ${r.main.name}`, r.main);
  for (const s of r.subpackages) row(`分包 ${s.name}`, s);
  row(`全包 ${r.full.name}`, r.full);
  lines.push('');
  lines.push(`结构校验: ${r.structure.pass ? '通过' : '未通过'}`);
  for (const i of r.structure.issues || []) lines.push(`  [${i.level}] ${i.msg}`);
  for (const n of r.notes || []) lines.push(`  note: ${n}`);
  lines.push(`总判定: ${r.overallPass ? 'PASS' : 'FAIL'}`);
  return lines.join('\n');
}

function writeReport(report, outFile) {
  if (!outFile) return;
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

module.exports = {
  APP, FULL, MAIN_LIMIT, TOTAL_LIMIT, SUB_LIMIT,
  computeLocalSizeReport, fromCiResult, formatText, writeReport, normalizeRoot,
};
