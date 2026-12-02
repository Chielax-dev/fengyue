#!/usr/bin/env node
/* 提交前的快速检查：脚本能解析、JSON 合法、素材包与图片一致 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
let bad = 0;
const ok = (msg) => console.log('  ✓ ' + msg);
const fail = (msg) => { console.log('  ✗ ' + msg); bad++; };

console.log('脚本语法');
for (const f of ['web/js/config.js', 'web/js/boat3d.js', 'web/js/pond.js', 'web/js/assets.js', 'electron/main.js', 'electron/preload.js', 'electron/desktop.js', 'electron/desktop-win32.js', 'scripts/pack-wallpaper.js', 'scripts/serve.js']) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
    ok(f);
  } catch (e) {
    fail(f + '\n' + String(e.stderr || e.message));
  }
}

console.log('配置文件');
for (const f of ['package.json', 'web/LivelyInfo.json', 'web/LivelyProperties.json', 'web/project.json', 'web/assets/boat.json']) {
  try {
    JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    ok(f);
  } catch (e) {
    fail(f + '：' + e.message);
  }
}

console.log('素材');
const assets = fs.readFileSync(path.join(ROOT, 'web/js/assets.js'), 'utf8');
for (const k of ['floor', 'leaves', 'koi', 'boatHull', 'boatFisher', 'boatOar', 'lilies', 'critters']) {
  if (assets.includes(`"${k}": "data:image/`)) ok(k);
  else fail(`assets.js 里缺少 ${k}（运行 npm run assets 重新打包）`);
}

const html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
for (const s of ['js/config.js', 'js/assets.js', 'js/boat3d.js', 'js/pond.js']) {
  if (html.includes(s)) ok('index.html 引用 ' + s);
  else fail('index.html 没有引用 ' + s);
}

if (bad) {
  console.log(`\n${bad} 项检查没通过`);
  process.exit(1);
}
console.log('\n全部通过');
