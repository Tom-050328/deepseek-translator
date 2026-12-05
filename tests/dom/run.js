/*
 * 用无头 Chrome 运行真实 DOM 测试：
 *   node tests/dom/run.js
 *
 * 不需要 Playwright 等依赖；把 --dump-dom 的输出重定向到文件后解析结果。
 * Windows 下请确保已安装 Chrome，或用 CHROME_PATH 指定可执行文件。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const FIXTURE = path.join(__dirname, 'fixture.html');
const OUT = path.join(__dirname, 'dom-dump.html');

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return '';
}

function fileUrl(file) {
  let resolved = path.resolve(file).replace(/\\/g, '/');
  if (!resolved.startsWith('/')) resolved = '/' + resolved;
  return encodeURI('file://' + resolved);
}

function decodeEntities(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function main() {
  const chrome = findChrome();
  if (!chrome) {
    console.error('未找到 Chrome / Edge。请安装 Chrome，或设置 CHROME_PATH 环境变量。');
    process.exitCode = 1;
    return;
  }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dst-chrome-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--allow-file-access-from-files',
    '--virtual-time-budget=5000',
    '--user-data-dir=' + profile,
    '--dump-dom',
    fileUrl(FIXTURE)
  ];

  const fd = fs.openSync(OUT, 'w');
  let result;
  try {
    result = spawnSync(chrome, args, {
      stdio: ['ignore', fd, 'ignore'],
      timeout: 90000,
      windowsHide: true
    });
  } finally {
    fs.closeSync(fd);
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch (e) {
      // ignore
    }
  }

  if (result.error) {
    console.error('启动浏览器失败：' + result.error.message);
    process.exitCode = 1;
    return;
  }

  const dump = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  const failedMatch = dump.match(/data-failed="(\d+)"/);
  const totalMatch = dump.match(/data-total="(\d+)"/);
  if (!failedMatch || !totalMatch) {
    console.error('没有从页面拿到测试结果（Chrome 退出码 ' + result.status + '）。');
    console.error(dump.slice(0, 1200));
    process.exitCode = 1;
    return;
  }

  const failed = Number(failedMatch[1]);
  const total = Number(totalMatch[1]);
  if (failed === 0) {
    console.log(`DOM tests passed: ${total}/${total}`);
    return;
  }

  console.error(`DOM tests failed: ${failed}/${total}`);
  const failuresMatch = dump.match(/<pre id="failures">([\s\S]*?)<\/pre>/);
  if (failuresMatch) console.error(decodeEntities(failuresMatch[1]));
  process.exitCode = 1;
}

main();
