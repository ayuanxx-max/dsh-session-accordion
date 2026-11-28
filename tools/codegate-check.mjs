#!/usr/bin/env node
/* CodeGate 工作区入口（薄包装）。
 *
 * 唯一实现是全局 ~/.dsh/tools/codegate-check.mjs；本文件不复制判定逻辑，
 * 因此所有工作区、所有会话始终执行同一份闸门。
 * 生成方式：node tools\sync-codegate.ps1（或 -Check 只比较）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const canonical = path.join(os.homedir(), '.dsh', 'tools', 'codegate-check.mjs');
if (!fs.existsSync(canonical)) {
  console.error('codegate: FAIL 缺少全局闸门 ' + canonical + '（先运行 sync-codegate.ps1）');
  process.exit(1);
}
const run = spawnSync(process.execPath, [canonical, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(run.status === null ? 1 : run.status);
