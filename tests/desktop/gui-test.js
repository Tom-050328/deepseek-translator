/*
 * 桌面版 UI 链路测试：启动 EXE → 投递剪贴板热键 → 浮窗流式翻译 → 截图。
 *   node tests/desktop/gui-test.js
 *
 * 仅在本机运行，使用临时配置和本地模拟 DeepSeek 接口。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert/strict');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const EXE = path.join(ROOT, 'dist', 'DeepSeekTranslator.exe');
const TOOLS = path.join(ROOT, 'tools');
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const DOCS = path.join(ROOT, 'docs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dst-gui-'));
const CONFIG = path.join(TMP, 'settings.ini');
const SHOT = path.join(DOCS, 'desktop-popup.png');

let server;
let appProcess = null;
let port = 0;
const stats = { requests: 0, streams: 0 };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function startServer() {
  server = http.createServer(async (req, res) => {
    if (req.url !== '/chat/completions' || req.method !== 'POST') {
      res.writeHead(404).end();
      return;
    }
    stats.requests += 1;
    await readBody(req);
    stats.streams += 1;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });
    const text = '山间一个宁静的清晨。';
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i += 2) {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: chars.slice(i, i + 2).join('') } }] }) + '\n\n');
      await new Promise((r) => setTimeout(r, 30));
    }
    res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
}

function compile(source, output, references) {
  const args = ['/nologo', '/target:exe', '/platform:anycpu', '/out:' + output];
  for (const reference of references) args.push('/reference:' + reference);
  args.push(source);
  const result = spawnSync(CSC, args, { stdio: 'ignore', windowsHide: true, timeout: 30000 });
  if (result.status !== 0) throw new Error('编译失败：' + output + ' (exit ' + result.status + ')');
}

function writeConfig() {
  const lines = [
    'BaseUrl=http://127.0.0.1:' + port,
    'ApiKey=test-key',
    'Model=deepseek-chat',
    'TargetLang=zh-CN',
    'Temperature=0.2',
    'MaxTokens=1024',
    'Glossary=',
    'SystemPrompt=',
    'AutoStart=false'
  ];
  fs.writeFileSync(CONFIG, lines.join('\n') + '\n', 'utf8');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  assert.ok(fs.existsSync(EXE), '请先运行 desktop\\build.ps1 构建 EXE');
  fs.mkdirSync(DOCS, { recursive: true });

  compile(
    path.join(TOOLS, 'capture_window.cs'),
    path.join(TOOLS, 'capture_window.exe'),
    ['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll']
  );
  compile(
    path.join(TOOLS, 'post_hotkey.cs'),
    path.join(TOOLS, 'post_hotkey.exe'),
    ['System.dll', 'System.Windows.Forms.dll']
  );

  await startServer();
  writeConfig();
  console.log('Mock API: http://127.0.0.1:' + port);

  appProcess = spawn(EXE, ['--startup'], {
    cwd: ROOT,
    detached: true,
    stdio: 'ignore',
    env: Object.assign({}, process.env, { DST_CONFIG: CONFIG })
  });
  appProcess.unref();
  await sleep(2800);

  const pid = appProcess.pid;
  const secondInstance = spawnSync(EXE, [], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { DST_CONFIG: CONFIG }),
    stdio: 'ignore',
    windowsHide: true,
    timeout: 15000
  });
  assert.equal(secondInstance.status, 0, '第二次启动未正常退出（exit ' + secondInstance.status + '）');
  await sleep(2500);
  const mainShot = path.join(DOCS, 'desktop-main.png');
  let mainCapture = { status: -1 };
  for (let attempt = 0; attempt < 10; attempt++) {
    mainCapture = spawnSync(
      path.join(TOOLS, 'capture_window.exe'),
      [String(pid), mainShot],
      { stdio: 'ignore', windowsHide: true, timeout: 15000 }
    );
    if (mainCapture.status === 0) break;
    await sleep(400);
  }
  assert.equal(mainCapture.status, 0, '第二次启动没有唤出主窗口（exit ' + mainCapture.status + '）');
  assert.ok(fs.existsSync(mainShot) && fs.statSync(mainShot).size > 5000, '主窗口截图为空');
  console.log('  ✓ 第二次启动唤出主窗口');

  const hotkey = spawnSync(
    path.join(TOOLS, 'post_hotkey.exe'),
    ['A quiet morning in the mountains.', '2'],
    { stdio: 'ignore', windowsHide: true, timeout: 10000 }
  );
  assert.equal(hotkey.status, 0, '投递热键失败（exit ' + hotkey.status + '）');
  console.log('  ✓ 已投递 Ctrl+Alt+C（剪贴板翻译）');

  const start = Date.now();
  while (Date.now() - start < 12000 && stats.streams === 0) {
    await sleep(200);
  }
  assert.ok(stats.streams > 0, '浮窗没有发出翻译请求');
  console.log('  ✓ 浮窗已发起流式请求');

  await sleep(1800);
  const capture = spawnSync(
    path.join(TOOLS, 'capture_window.exe'),
    [String(pid), SHOT, 'DeepSeek 翻译'],
    { stdio: 'ignore', windowsHide: true, timeout: 15000 }
  );
  assert.equal(capture.status, 0, '浮窗截图失败（exit ' + capture.status + '）');
  assert.ok(fs.existsSync(SHOT) && fs.statSync(SHOT).size > 5000, '浮窗截图为空');
  console.log('  ✓ 浮窗截图：' + path.relative(ROOT, SHOT));

  console.log('\n桌面浮窗链路测试通过');
}

async function cleanup() {
  if (appProcess && appProcess.pid) {
    try {
      spawnSync('taskkill', ['/PID', String(appProcess.pid), '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
    } catch (e) {
      // ignore
    }
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch (e) {
    // ignore
  }
}

main()
  .then(async () => {
    await cleanup();
    process.exitCode = 0;
  })
  .catch(async (error) => {
    console.error('\n桌面浮窗测试失败：');
    console.error(error && error.stack ? error.stack : error);
    await cleanup();
    process.exitCode = 1;
  });
