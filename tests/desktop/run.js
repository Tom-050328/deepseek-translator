/*
 * 桌面 EXE 端到端测试：本地模拟 DeepSeek SSE 接口，调用 EXE 的 CLI 模式。
 *   node tests/desktop/run.js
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
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dst-desktop-'));
const CONFIG = path.join(TMP, 'settings.ini');
const OUT = path.join(TMP, 'out.txt');

let server;
let port;
const stats = { requests: 0, auth: '', model: '', user: '', stream: false };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function startServer() {
  server = http.createServer(async (req, res) => {
    if (req.url === '/chat/completions' && req.method === 'POST') {
      stats.requests += 1;
      stats.auth = req.headers.authorization || '';
      const body = JSON.parse(await readBody(req));
      stats.model = body.model;
      stats.stream = body.stream === true;
      const messages = body.messages || [];
      stats.user = messages.length ? String(messages[messages.length - 1].content) : '';

      if (stats.auth === 'Bearer bad-key') {
        sendJson(res, 401, { error: { message: 'Authentication Fails' } });
        return;
      }
      if (stats.user.includes('401TEST')) {
        sendJson(res, 401, { error: { message: 'Authentication Fails' } });
        return;
      }

      if (body.stream) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        });
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '桌面' } }] }) + '\n\n');
        await new Promise((resolve) => setTimeout(resolve, 30));
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '译文' }, finish_reason: 'stop' }] }) + '\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      sendJson(res, 200, {
        model: body.model || 'deepseek-chat',
        choices: [{ message: { content: '桌面译文' }, finish_reason: 'stop' }]
      });
      return;
    }
    sendJson(res, 404, { error: { message: 'not found' } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
}

function writeConfig(overrides) {
  const values = Object.assign(
    {
      BaseUrl: 'http://127.0.0.1:' + port,
      ApiKey: 'test-key',
      Model: 'deepseek-chat',
      TargetLang: 'zh-CN',
      Temperature: '0.2',
      MaxTokens: '2048',
      Glossary: 'API => 接口',
      SystemPrompt: ''
    },
    overrides || {}
  );
  const lines = Object.keys(values).map((key) => key + '=' + String(values[key]).replace(/\n/g, '\\n'));
  fs.writeFileSync(CONFIG, lines.join('\n') + '\n', 'utf8');
}

function runExe(args, timeoutMs, options) {
  try {
    fs.unlinkSync(OUT);
  } catch (e) {
    // ignore
  }
  const env = Object.assign({}, process.env);
  if (!options || options.useConfig !== false) env.DST_CONFIG = CONFIG;
  else delete env.DST_CONFIG;
  return new Promise((resolve) => {
    let finished = false;
    const child = spawn(EXE, args, {
      cwd: ROOT,
      env,
      stdio: 'ignore',
      windowsHide: true
    });
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        child.kill();
      } catch (e) {
        // ignore
      }
      resolve({ status: null, output: '', error: new Error('EXE 超时') });
    }, timeoutMs || 30000);
    child.on('error', (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ status: null, output: '', error });
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({
        status: code,
        output: fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '',
        error: null
      });
    });
  });
}

async function main() {
  if (!fs.existsSync(EXE)) throw new Error('找不到 EXE，请先运行 desktop\\build.ps1');
  await startServer();
  console.log('Mock API: http://127.0.0.1:' + port);

  writeConfig();
  let result = await runExe(['--translate', 'Hello desktop', '--out', OUT]);
  assert.equal(result.status, 0, 'CLI 退出码：' + result.status + ' ' + result.output + (result.error ? result.error.message : ''));
  assert.equal(result.output.trim(), '桌面译文');
  assert.equal(stats.auth, 'Bearer test-key');
  assert.equal(stats.model, 'deepseek-chat');
  assert.equal(stats.stream, true);
  assert.ok(stats.user.includes('Simplified Chinese'));
  assert.ok(stats.user.includes('API => 接口'));
  assert.ok(stats.user.includes('Hello desktop'));
  console.log('  ✓ CLI 流式翻译 / 请求头 / 模型 / 术语表');

  result = await runExe(['--export', path.join(TMP, 'export.json'), '--out', OUT]);
  assert.equal(result.status, 0, result.output);
  const exported = JSON.parse(fs.readFileSync(path.join(TMP, 'export.json'), 'utf8'));
  assert.equal(exported.app, 'deepseek-translator');
  assert.equal(exported.settings.baseUrl, 'http://127.0.0.1:' + port);
  assert.equal(exported.settings.apiKey, 'test-key');
  assert.equal(exported.settings.targetLang, 'zh-CN');
  console.log('  ✓ 导出扩展可识别的 JSON');

  const importJson = {
    app: 'deepseek-translator',
    settings: {
      baseUrl: 'http://127.0.0.1:' + port,
      apiKey: 'imported-key',
      model: 'deepseek-chat',
      targetLang: 'ja',
      temperature: 0.1,
      maxTokens: 1024,
      glossary: '',
      systemPrompt: ''
    }
  };
  const importPath = path.join(TMP, 'import.json');
  fs.writeFileSync(importPath, JSON.stringify(importJson), 'utf8');
  result = await runExe(['--import', importPath, '--out', OUT]);
  assert.equal(result.status, 0, result.output);
  const configText = fs.readFileSync(CONFIG, 'utf8');
  assert.ok(configText.includes('ApiKey=imported-key'));
  assert.ok(configText.includes('TargetLang=ja'));
  console.log('  ✓ 从扩展 JSON 导入配置');

  result = await runExe(['--translate', 'Hello again', '--out', OUT]);
  assert.equal(result.status, 0, result.output);
  assert.equal(stats.auth, 'Bearer imported-key');
  assert.ok(stats.user.includes('Japanese'));
  console.log('  ✓ 导入后的配置生效');

  writeConfig({ ApiKey: 'bad-key' });
  result = await runExe(['--translate', '401TEST', '--out', OUT]);
  assert.equal(result.status, 1);
  assert.ok(result.output.startsWith('ERROR:'), result.output);
  assert.ok(result.output.includes('API Key'), result.output);
  console.log('  ✓ 401 错误提示');

  const before = stats.requests;
  writeConfig({ BaseUrl: 'https://api.deepseek.com', ApiKey: '' });
  result = await runExe(['--translate', 'No key', '--out', OUT]);
  assert.equal(result.status, 1);
  assert.ok(result.output.includes('API Key'), result.output);
  assert.equal(stats.requests, before, '缺少 Key 时不应发起请求');
  console.log('  ✓ 缺少 API Key 时提前报错');

  result = await runExe(['--diag', '--out', OUT]);
  assert.equal(result.status, 0);
  assert.ok(result.output.includes('settings='));
  console.log('  ✓ 诊断输出');

  result = await runExe(['--diag', '--out', OUT], 15000, { useConfig: false });
  assert.equal(result.status, 0, result.output);
  const portableLine = result.output.split(/\r?\n/).find((line) => line.startsWith('settings=')) || '';
  assert.ok(
    portableLine.replace(/\//g, '\\').toLowerCase().endsWith('\\dist\\settings.ini'),
    '便携配置路径不正确：' + portableLine
  );
  console.log('  ✓ 便携配置保存在 EXE 同目录');

  const portableDir = path.join(TMP, 'portable');
  fs.mkdirSync(portableDir, { recursive: true });
  const portableExe = path.join(portableDir, 'DeepSeekTranslator.exe');
  fs.copyFileSync(EXE, portableExe);
  const portableJson = path.join(TMP, 'portable-import.json');
  fs.writeFileSync(
    portableJson,
    JSON.stringify({
      settings: {
        baseUrl: 'http://127.0.0.1:' + port,
        apiKey: 'portable-key',
        model: 'deepseek-chat',
        targetLang: 'zh-CN'
      }
    }),
    'utf8'
  );
  const portableOut = path.join(TMP, 'portable-out.txt');
  const portableEnv = Object.assign({}, process.env);
  delete portableEnv.DST_CONFIG;
  const portableResult = spawnSync(
    portableExe,
    ['--import', portableJson, '--out', portableOut],
    { cwd: portableDir, env: portableEnv, stdio: 'ignore', timeout: 20000 }
  );
  assert.equal(portableResult.status, 0, '便携模式导入失败');
  assert.ok(fs.existsSync(path.join(portableDir, 'settings.ini')), '便携 settings.ini 未生成');
  assert.ok(fs.readFileSync(path.join(portableDir, 'settings.ini'), 'utf8').includes('ApiKey=portable-key'));
  console.log('  ✓ 便携模式可实际写入 settings.ini');

  const extDir = path.join(TMP, 'extension');
  result = await runExe(['--extract-extension', extDir, '--out', OUT]);
  assert.equal(result.status, 0, result.output);
  assert.ok(fs.existsSync(path.join(extDir, 'manifest.json')), 'manifest.json missing');
  assert.ok(fs.existsSync(path.join(extDir, 'src', 'background', 'service-worker.js')), 'service worker missing');
  const extractedManifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  assert.equal(extractedManifest.manifest_version, 3);
  console.log('  ✓ 内嵌浏览器扩展解压');

  console.log('\n桌面端测试全部通过');
}

async function cleanup() {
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
    console.error('\n桌面端测试失败：');
    console.error(error && error.stack ? error.stack : error);
    await cleanup();
    process.exitCode = 1;
  });
