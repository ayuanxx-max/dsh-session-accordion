#!/usr/bin/env node
/* CodeGate 闸门（dsh-session-accordion 本仓库，机械校验，不做评审）。
 *
 * 适用范围：每次 commit 前（.git/hooks/pre-commit）与 commit-msg 阶段。
 * 前置条件：判定层已由独立只读 agent 产出 .review/verdict.json；需求账本 .review/requirements.json 已绑定。
 * 保证：暂存区有代码改动时，下列条件全部成立才放行（否则 exit 1）：
 *   verdict=pass / factsSha256 与当前事实摘要一致 / blocking 为空 / 九条准则逐条 pass /
 *   账本每个 id 在 goal_coverage 里 met=true 且 how 带文件或命令证据 / requirementsSha256 一致。
 * 不保证：verdict 的质量（那是审核者的事）；受 CODEGATE_ALLOW_UNREVIEWED=1 越权放行（写 overrides.log）。
 * 失效模式：全局 facts 工具缺失 -> 明确报错 exit 1；暂存区只有文档 -> SKIP。
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { unlinkSync } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.html', '.css', '.yml', '.yaml', '.py', '.ps1', '.sh']);
const SKIP_PREFIX = ['docs/', '.review/', 'node_modules/', 'vendor/'];
const SKIP_FILES = new Set(['README.md', 'CHANGELOG.md', 'package-lock.json']);
const CRITERIA = ['quality', 'goal', 'completeness', 'performance', 'compatibility', 'version_conflict', 'language_efficiency', 'simplicity', 'evidence'];

function args(argv) {
  const out = { dir: process.cwd(), stage: 'pre-commit', msgFile: '', allow: process.env.CODEGATE_ALLOW_UNREVIEWED === '1' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dir') out.dir = path.resolve(argv[(i += 1)]);
    else if (a === '--stage') out.stage = argv[(i += 1)];
    else if (a === '--msg-file') out.msgFile = argv[(i += 1)];
    else if (a === '--allow-unreviewed') out.allow = true;
  }
  return out;
}

function git(dir, argv) {
  return execFileSync('git', argv, { cwd: dir, encoding: 'utf8' }).trim();
}

function codeStaged(dir) {
  let raw = '';
  /* 取不到暂存区不等于「没有改动」：返回 null 由调用方 exit 1，避免静默放行 */
  try { raw = git(dir, ['diff', '--cached', '--name-only', '--diff-filter=ACMR']); } catch (err) { return null; }
  return raw.split('\n').map((s) => s.trim()).filter((f) => {
    if (f === '' || SKIP_FILES.has(f)) return false;
    if (SKIP_PREFIX.some((p) => f.startsWith(p))) return false;
    return CODE_EXT.has(path.extname(f).toLowerCase());
  });
}

function factsTool(dir) {
  const candidates = [
    path.join(os.homedir(), '.dsh', 'tools', 'code-review-facts.js'),
    path.join(dir, 'tools', 'code-review-facts.js'),
  ];
  for (const c of candidates) { if (fs.existsSync(c)) return c; }
  return null;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { return null; }
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch (err) { return ''; }
}

function runFacts(dir, tool) {
  /* 先删旧摘要：采集失败时不能拿上一轮的 sha 冒充当前事实 */
  for (const name of ['facts.sha256', 'facts.json']) {
    try { fs.unlinkSync(path.join(dir, '.review', name)); } catch (err) { /* 本来就没有 */ }
  }
  const run = spawnSync(process.execPath, [tool, '--dir', dir], { cwd: dir, stdio: 'ignore' });
  if (run.status !== 0) throw new Error('code-review-facts.js 退出码 ' + String(run.status) + '（' + String(run.stderr || '').slice(0, 120) + '）');
  const sha = readText(path.join(dir, '.review', 'facts.sha256'));
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('facts.sha256 未生成或格式不对：' + sha.slice(0, 16));
  return sha;
}

function evidenceIn(how) {
  if (typeof how !== 'string' || how.trim().length < 8) return false;
  return /[\/\\]|\.js|\.mjs|\.html|\.json|node |npm |git |checks:/.test(how);
}

function verdictProblems(dir, factsSha) {
  const problems = [];
  const verdict = readJson(path.join(dir, '.review', 'verdict.json'));
  if (verdict === null) return ['.review/verdict.json 缺失或不是合法 JSON（先让独立只读审核者产出判定）'];
  if (verdict.verdict !== 'pass') problems.push('verdict=' + String(verdict.verdict) + '（只接受 pass）');
  if (verdict.factsSha256 !== factsSha) {
    problems.push('verdict.factsSha256 与当前事实摘要不一致（判定已过期：' + String(verdict.factsSha256 || '').slice(0, 12) + ' != ' + factsSha.slice(0, 12) + '）');
  }
  const reqSha = readText(path.join(dir, '.review', 'requirements.sha256'));
  if (reqSha !== '' && verdict.requirementsSha256 !== reqSha) problems.push('verdict.requirementsSha256 与 requirements.sha256 不一致');
  if (!Array.isArray(verdict.blocking)) problems.push('verdict.blocking 必须是数组');
  else if (verdict.blocking.length > 0) problems.push('blocking 非空（' + verdict.blocking.length + ' 项）');
  const criteria = verdict.criteria || {};
  for (const k of CRITERIA) { if (criteria[k] !== 'pass') problems.push('准则 ' + k + '=' + String(criteria[k])); }
  const ledger = readJson(path.join(dir, '.review', 'requirements.json'));
  const ids = ledger && Array.isArray(ledger.requirements) ? ledger.requirements.map((r) => r.id) : [];
  const cover = Array.isArray(verdict.goal_coverage) ? verdict.goal_coverage : [];
  for (const id of ids) {
    const hit = cover.find((c) => c && c.id === id);
    if (!hit) problems.push('goal_coverage 缺 ' + id);
    else if (hit.met !== true) problems.push(id + ' 未达成');
    else if (!evidenceIn(hit.how)) problems.push(id + ' 的 how 没有文件/命令证据');
  }
  return problems;
}

function override(dir, reason) {
  const line = new Date().toISOString() + ' ' + reason + '\n';
  try { fs.appendFileSync(path.join(dir, '.review', 'overrides.log'), line); } catch (err) { /* ignore */ }
  console.log('codegate: OVERRIDE 越权放行（已记 .review/overrides.log）: ' + reason);
  return 0;
}

function main() {
  const opt = args(process.argv.slice(2));
  const files = codeStaged(opt.dir);
  if (files === null) { console.log('codegate: FAIL 读不到暂存区（git diff --cached 失败），拒绝静默放行'); return 1; }
  if (files.length === 0) { console.log('codegate: SKIP 暂存区没有代码改动'); return 0; }
  const tool = factsTool(opt.dir);
  if (tool === null) { console.log('codegate: FAIL 找不到 code-review-facts.js（全局 ~/.dsh/tools/ 或本仓库 tools/）'); return 1; }
  let factsSha = '';
  try { factsSha = runFacts(opt.dir, tool); } catch (err) { console.log('codegate: FAIL 事实层跑不起来: ' + err.message); return 1; }
  if (opt.stage === 'commit-msg') {
    const msg = readText(opt.msgFile);
    if (!msg.includes('CodeGate-Pass: ' + factsSha)) {
      const reason = '提交说明缺少 CodeGate-Pass: ' + factsSha;
      if (opt.allow) return override(opt.dir, reason);
      console.log('codegate: FAIL ' + reason);
      return 1;
    }
    console.log('codegate: PASS commit-msg（facts ' + factsSha.slice(0, 12) + '）');
    return 0;
  }
  const problems = verdictProblems(opt.dir, factsSha);
  if (problems.length > 0) {
    if (opt.allow) return override(opt.dir, problems.join('; '));
    for (const p of problems) console.log('codegate: FAIL ' + p);
    console.log('codegate: 待审内容 = ' + files.length + ' 个文件；facts ' + factsSha.slice(0, 12));
    return 1;
  }
  console.log('codegate: PASS 代码改动 ' + files.length + ' 个文件，判定钉在 facts ' + factsSha.slice(0, 12));
  return 0;
}

process.exitCode = main();
