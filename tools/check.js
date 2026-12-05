/*
 * 零依赖静态检查：
 *   - manifest.json 可解析
 *   - manifest 引用的文件都存在
 *   - 所有 JS 语法可编译
 *   - 图标是有效 PNG
 *
 * 用法：node tools/check.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
let failures = 0;
let checks = 0;

function check(condition, message) {
  checks += 1;
  if (condition) return true;
  failures += 1;
  console.error('  \u2717 ' + message);
  return false;
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walk(rel, out);
    } else {
      out.push(rel);
    }
  }
  return out;
}

function main() {
  console.log('检查 manifest.json…');
  let manifest;
  try {
    manifest = readJson('manifest.json');
    check(manifest.manifest_version === 3, 'manifest_version 必须为 3');
    check(typeof manifest.name === 'string' && manifest.name, '缺少 name');
    check(/^\d+\.\d+\.\d+$/.test(manifest.version), 'version 必须是 x.y.z');
  } catch (error) {
    console.error('  \u2717 manifest.json 无法解析：' + error.message);
    process.exitCode = 1;
    return;
  }

  const referenced = new Set();
  for (const size of Object.keys(manifest.icons || {})) referenced.add(manifest.icons[size]);
  for (const size of Object.keys((manifest.action && manifest.action.default_icon) || {})) {
    referenced.add(manifest.action.default_icon[size]);
  }
  if (manifest.action && manifest.action.default_popup) referenced.add(manifest.action.default_popup);
  if (manifest.background && manifest.background.service_worker) referenced.add(manifest.background.service_worker);
  if (manifest.options_ui && manifest.options_ui.page) referenced.add(manifest.options_ui.page);
  for (const script of manifest.content_scripts || []) {
    for (const file of script.js || []) referenced.add(file);
    for (const file of script.css || []) referenced.add(file);
  }

  console.log('检查引用的文件…');
  for (const file of referenced) {
    check(exists(file), 'manifest 引用了不存在的文件：' + file);
  }

  console.log('检查图标…');
  for (const file of referenced) {
    if (!file.endsWith('.png')) continue;
    const buffer = fs.readFileSync(path.join(ROOT, file));
    check(
      buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47,
      '不是有效的 PNG：' + file
    );
  }

  console.log('检查内容脚本依赖顺序…');
  const contentSource = fs.readFileSync(path.join(ROOT, 'src/content/content.js'), 'utf8');
  for (const script of manifest.content_scripts || []) {
    const js = script.js || [];
    const required = ['src/shared/constants.js', 'src/shared/utils.js', 'src/shared/markers.js'];
    if (contentSource.includes('DST.batcher')) required.push('src/shared/batcher.js');
    for (const file of required) {
      check(js.includes(file), '内容脚本缺少依赖：' + file);
    }
    const contentIndex = js.indexOf('src/content/content.js');
    if (check(contentIndex >= 0, '内容脚本缺少 src/content/content.js')) {
      for (const file of required) {
        const index = js.indexOf(file);
        if (index >= 0) check(index < contentIndex, file + ' 必须在 content.js 之前加载');
      }
    }
  }

  console.log('编译检查 JS…');
  const files = walk('src', []).filter((file) => file.endsWith('.js'));
  for (const file of files) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    try {
      new vm.Script(source, { filename: file });
    } catch (error) {
      failures += 1;
      console.error('  \u2717 语法错误 ' + file + '：' + error.message);
    }
    checks += 1;
  }

  console.log('检查页面脚本引用…');
  for (const page of ['src/popup/popup.html', 'src/options/options.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const re = /<script\s+src="([^"]+)"/g;
    let match;
    while ((match = re.exec(html))) {
      const src = match[1];
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(page), src));
      check(exists(resolved), page + ' 引用了不存在的脚本：' + resolved);
    }
    const cssRe = /<link\s+rel="stylesheet"\s+href="([^"]+)"/g;
    while ((match = cssRe.exec(html))) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(page), match[1]));
      check(exists(resolved), page + ' 引用了不存在的样式：' + resolved);
    }
  }

  console.log('检查 Service Worker importScripts…');
  const sw = fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8');
  const importRe = /importScripts\(([\s\S]*?)\);/m;
  const importMatch = sw.match(importRe);
  if (check(Boolean(importMatch), '没有找到 importScripts')) {
    const paths = importMatch[1].match(/'([^']+)'/g) || [];
    for (const quoted of paths) {
      const rel = quoted.slice(1, -1);
      const resolved = path.posix.normalize(path.posix.join('src/background', rel));
      check(exists(resolved), 'Service Worker 引用了不存在的脚本：' + resolved);
    }
  }

  console.log('');
  if (failures) {
    console.error(`${failures} 项检查失败（共 ${checks} 项）`);
    process.exitCode = 1;
  } else {
    console.log(`全部检查通过（${checks} 项）`);
  }
}

main();
