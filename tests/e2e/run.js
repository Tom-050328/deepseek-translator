/*
 * 端到端测试：真实 Chrome + 已加载的扩展 + 本地模拟 DeepSeek 接口。
 *
 *   node tests/e2e/run.js
 *
 * 覆盖：
 *   - 扩展 Service Worker 启动、设置写入
 *   - 自动整页翻译（双语、行内链接、按钮、表格、跳过 pre/隐藏文本）
 *   - 徽标、页面状态、缓存
 *   - 恢复原文、刷新后命中缓存（不再请求接口）
 *   - 划词按钮 + 流式翻译面板
 *   - 设置页加载、弹窗加载
 *   - 截图输出到 docs/
 *
 * 需要本机 Chrome；沙箱环境可能需要放宽权限以允许 Chrome 的命名管道 IPC。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert/strict');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const DOCS = path.join(ROOT, 'docs');
const CHROME = process.env.CHROME_PATH || findChrome();

let server;
let browserProcess;
let browser;
let profileDir;
let serverPort;
let stats = { requests: 0, batches: 0, streams: 0 };
let stderrLogPath = '';

const results = [];

function findChrome() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || '';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, options) {
  const opts = options || {};
  const timeout = opts.timeout || 20000;
  const interval = opts.interval || 200;
  const label = opts.label || 'condition';
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error('等待超时：' + label + (lastError ? '（' + lastError.message + '）' : ''));
}

function logStep(name) {
  console.log('  · ' + name);
}

/* ------------------------------------------------------------------ */
/* 模拟页面与接口                                                      */
/* ------------------------------------------------------------------ */

const DICT = {
  'FIELD NOTES': '野外笔记',
  '{{0}}FIELD NOTES{{/0}}': '{{0}}野外笔记{{/0}}',
  'TRAIL JOURNAL · WINTER': '小径手记 · 冬季',
  'Trail journal · Winter': '小径手记 · 冬季',
  '{{0}}Guide{{/0}}{{1}}Gear{{/1}}{{2}}About{{/2}}': '{{0}}指南{{/0}} {{1}}装备{{/1}} {{2}}关于{{/2}}',
  '{{0}}Guide{{/0}} {{1}}Gear{{/1}} {{2}}About{{/2}}': '{{0}}指南{{/0}} {{1}}装备{{/1}} {{2}}关于{{/2}}',
  'A Quiet Morning in the Mountains': '山间宁静的清晨',
  'A quiet morning in the mountains.': '山间一个宁静的清晨。',
  'The trail begins at the old stone bridge, where {{0}}the river{{/0}} is still cold.':
    '小径从古老的石桥开始，{{0}}河水{{/0}}依然冰凉。',
  'Bring water, a light jacket, and a map.': '带上水、一件轻便外套和一张地图。',
  'Read the {{0}}full guide{{/0}} before you go.': '出发前请阅读{{0}}完整指南{{/0}}。',
  'Before you go': '出发之前',
  'Start early.': '尽早出发。',
  'Tell someone your plan.': '把计划告诉身边的人。',
  'Leave no trace.': '不留痕迹。',
  Distance: '距离',
  Elevation: '爬升',
  '8.4 km': '8.4 公里',
  '420 m': '420 米',
  'Start hiking': '开始徒步'
};

function translateText(text) {
  const key = String(text || '').trim();
  if (key === 'OK') return 'OK';
  if (DICT[key]) return DICT[key];
  return '【译】' + key;
}

function extractBatchPayload(user) {
  const marker = 'Segments to translate (JSON object, keys are segment ids):\n';
  const start = user.indexOf(marker);
  if (start < 0) return null;
  const from = start + marker.length;
  const end = user.indexOf('\n\nOutput:', from);
  if (end < 0) return null;
  try {
    return JSON.parse(user.slice(from, end));
  } catch (e) {
    return null;
  }
}

function extractSingleText(user) {
  const marker = 'Text to translate:\n';
  const index = user.lastIndexOf(marker);
  return index >= 0 ? user.slice(index + marker.length) : '';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(
    status,
    Object.assign(
      {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Access-Control-Allow-Origin': '*'
      },
      extraHeaders || {}
    )
  );
  res.end(body);
}

const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>A Quiet Morning in the Mountains</title>
<style>
  :root { --ink:#1d2433; --muted:#6b7280; --line:#e6e2d8; --paper:#fbf9f3; --accent:#2f6f4e; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family: Georgia, "Times New Roman", serif; line-height:1.65; }
  .site-header { border-bottom:1px solid var(--line); background:rgba(251,249,243,.92); }
  .wrap { max-width:820px; margin:0 auto; padding:0 28px; }
  .site-header .wrap { display:flex; align-items:center; justify-content:space-between; height:64px; }
  .brand { font-family: ui-sans-serif, system-ui, sans-serif; font-size:13px; letter-spacing:.18em; font-weight:700; color:var(--accent); text-decoration:none; }
  nav { display:flex; gap:18px; font-family: ui-sans-serif, system-ui, sans-serif; font-size:12.5px; }
  nav a { color:var(--muted); text-decoration:none; }
  article { padding:56px 0 70px; }
  .eyebrow { font-family: ui-sans-serif, system-ui, sans-serif; font-size:11px; letter-spacing:.16em; text-transform:uppercase; color:var(--accent); }
  h1 { font-size:46px; line-height:1.15; margin:10px 0 18px; font-weight:500; }
  .lead { font-size:20px; color:#3a4254; }
  p { margin:0 0 18px; font-size:17px; }
  a { color:var(--accent); text-underline-offset:3px; }
  blockquote { margin:28px 0; padding:16px 20px; border-left:3px solid var(--accent); background:#f2efe4; font-size:17px; }
  h2 { font-size:28px; font-weight:500; margin:34px 0 12px; }
  ul { padding-left:22px; }
  li { margin:8px 0; font-size:17px; }
  table { width:100%; border-collapse:collapse; margin:26px 0; font-family: ui-sans-serif, system-ui, sans-serif; font-size:13px; }
  th, td { text-align:left; padding:11px 12px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:600; }
  .cta { margin-top:32px; }
  button { font-family: ui-sans-serif, system-ui, sans-serif; font-size:13px; font-weight:600; color:#fff; background:var(--accent); border:0; border-radius:999px; padding:11px 22px; }
  pre { background:#20242e; color:#e8e6df; padding:16px 18px; border-radius:10px; overflow:auto; font-size:12.5px; }
  .cap { margin-top:34px; font-family: ui-sans-serif, system-ui, sans-serif; font-size:11.5px; color:var(--muted); }
</style>
</head>
<body>
<header class="site-header notranslate">
  <div class="wrap">
    <a class="brand" href="/">FIELD NOTES</a>
    <nav><a href="/guide">Guide</a><a href="/gear">Gear</a><a href="/about">About</a></nav>
  </div>
</header>
<main class="wrap">
  <article>
    <div class="eyebrow">Trail journal · Winter</div>
    <h1>A Quiet Morning in the Mountains</h1>
    <p class="lead">A quiet morning in the mountains.</p>
    <p>The trail begins at the old stone bridge, where <a href="/guide">the river</a> is still cold.</p>
    <p>Bring water, a light jacket, and a map.</p>
    <blockquote>Read the <a href="https://example.com/guide">full guide</a> before you go.</blockquote>
    <h2>Before you go</h2>
    <ul>
      <li>Start early.</li>
      <li>Tell someone your plan.</li>
      <li>Leave no trace.</li>
    </ul>
    <table>
      <tbody>
        <tr><th>Distance</th><td>8.4 km</td></tr>
        <tr><th>Elevation</th><td>420 m</td></tr>
      </tbody>
    </table>
    <div class="cta"><button type="button">Start hiking</button></div>
    <p style="display:none">Hidden text must not be translated.</p>
    <pre>const answer = 42;</pre>
    <p class="cap">A demo page for the DeepSeek translator end-to-end test.</p>
  </article>
</main>
</body>
</html>`;

function startServer() {
  server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/__stats') {
        sendJson(res, 200, stats);
        return;
      }
      if (url.pathname === '/__reset') {
        stats = { requests: 0, batches: 0, streams: 0 };
        sendJson(res, 200, { ok: true });
        return;
      }
      if (url.pathname === '/chat/completions' && req.method === 'POST') {
        stats.requests += 1;
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw);
        } catch (e) {
          sendJson(res, 400, { error: { message: 'invalid json' } });
          return;
        }
        const messages = body.messages || [];
        const user = messages.length ? String(messages[messages.length - 1].content || '') : '';
        const payload = extractBatchPayload(user);

        if (body.stream === true) {
          stats.streams += 1;
          const selectedText = extractSingleText(user);
          stats.lastText = selectedText;
          const text = translateText(selectedText);
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            'Access-Control-Allow-Origin': '*'
          });
          const chars = Array.from(text);
          for (let i = 0; i < chars.length; i += 2) {
            const chunk = chars.slice(i, i + 2).join('');
            res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: chunk } }] }) + '\n\n');
            await sleep(18);
          }
          res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n');
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        if (payload) {
          stats.batches += 1;
          const out = {};
          for (const key of Object.keys(payload)) out[key] = translateText(payload[key]);
          sendJson(res, 200, {
            model: body.model || 'deepseek-chat',
            choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 }
          });
          return;
        }

        const text = translateText(extractSingleText(user));
        sendJson(res, 200, {
          model: body.model || 'deepseek-chat',
          choices: [{ message: { content: text }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 }
        });
        return;
      }
      if (url.pathname === '/' || url.pathname === '/guide') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(PAGE_HTML);
        return;
      }
      sendJson(res, 404, { error: { message: 'not found' } });
    } catch (error) {
      console.error('[mock]', error);
      try {
        sendJson(res, 500, { error: { message: String(error && error.message) } });
      } catch (e) {
        // ignore
      }
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

/* ------------------------------------------------------------------ */
/* CDP                                                                 */
/* ------------------------------------------------------------------ */

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.eventHandlers = [];
    this.ws = null;
  }

  onEvent(handler) {
    this.eventHandlers.push(handler);
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const onError = (event) => reject(new Error('CDP WebSocket 连接失败：' + (event && event.message ? event.message : this.wsUrl)));
      ws.addEventListener('open', () => {
        ws.removeEventListener('error', onError);
        resolve();
      });
      ws.addEventListener('error', onError);
      ws.addEventListener('message', (event) => this.handleMessage(event.data));
      ws.addEventListener('close', () => {
        for (const entry of this.pending.values()) entry.reject(new Error('CDP 连接已关闭'));
        this.pending.clear();
      });
    });
  }

  handleMessage(data) {
    let message;
    try {
      message = JSON.parse(String(data));
    } catch (e) {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else entry.resolve(message.result || {});
      return;
    }
    if (!message.id) {
      for (const handler of this.eventHandlers) {
        try {
          handler(message);
        } catch (e) {
          // ignore listener errors
        }
      }
    }
  }

  send(method, params, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error('CDP 超时：' + method));
      }, 60000);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        }
      });
      this.ws.send(JSON.stringify(payload));
    });
  }
}

async function attach(browserClient, targetId) {
  const { sessionId } = await browserClient.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browserClient.send(method, params, sessionId);
  return {
    sessionId,
    send,
    async eval(expression) {
      const response = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true
      });
      if (response.exceptionDetails) {
        const detail = response.exceptionDetails;
        throw new Error((detail.exception && detail.exception.description) || detail.text || '页面脚本执行失败');
      }
      return response.result ? response.result.value : undefined;
    }
  };
}

async function listTargets(port) {
  const response = await fetch('http://127.0.0.1:' + port + '/json/list');
  return response.json();
}

async function screenshot(session, file) {
  const { data } = await session.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}

/* ------------------------------------------------------------------ */
/* 测试                                                                */
/* ------------------------------------------------------------------ */

async function run() {
  if (!CHROME) throw new Error('未找到 Chrome，请设置 CHROME_PATH');
  fs.mkdirSync(DOCS, { recursive: true });

  logStep('启动本地页面与模拟 DeepSeek 接口');
  serverPort = await startServer();
  const demoUrl = 'http://127.0.0.1:' + serverPort + '/';
  console.log('    服务地址：' + demoUrl);

  logStep('启动无头 Chrome 并加载扩展');
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dst-e2e-'));
  const stderrLog = path.join(profileDir, 'chrome-stderr.log');
  stderrLogPath = stderrLog;
  const stderrFd = fs.openSync(stderrLog, 'w');
  browserProcess = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--remote-allow-origins=*',
      '--remote-debugging-port=0',
      '--enable-unsafe-extension-debugging',
      '--user-data-dir=' + profileDir,
      '--disable-extensions-except=' + ROOT,
      '--load-extension=' + ROOT,
      '--window-size=1280,900',
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', stderrFd], windowsHide: true }
  );

  const portFile = path.join(profileDir, 'DevToolsActivePort');
  const devtools = await waitFor(
    () => {
      if (!fs.existsSync(portFile)) return null;
      const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (lines.length < 2) return null;
      return { port: Number(lines[0]), path: lines[1] };
    },
    { timeout: 30000, label: 'DevToolsActivePort' }
  );

  browser = new Cdp('ws://127.0.0.1:' + devtools.port + devtools.path);
  await browser.connect();
  logStep('连接浏览器 CDP：127.0.0.1:' + devtools.port);

  const swTarget = await waitFor(
    async () => {
      const targets = await listTargets(devtools.port);
      return targets.find((target) => target.type === 'service_worker' && target.url.includes('/src/background/service-worker.js'));
    },
    { timeout: 30000, label: '扩展 Service Worker' }
  );
  const extensionId = new URL(swTarget.url).host;
  console.log('    扩展 ID：' + extensionId);

  // Edge/Chrome 可能让 MV3 Service Worker 处于休眠状态，直接 attach 后 evaluate 会挂起。
  // 改用一个扩展页面作为控制面：它同样能访问 storage / tabs / action，并且发消息会唤醒 SW。
  const controlUrl = `chrome-extension://${extensionId}/src/options/options.html`;
  const controlTarget = await browser.send('Target.createTarget', { url: controlUrl });
  const control = await attach(browser, controlTarget.targetId);
  await control.send('Page.enable');
  await control.send('Runtime.enable');
  await waitFor(() => control.eval('document.readyState === "complete"'), { label: '扩展控制页加载' });
  logStep('已打开扩展控制页');

  const testSettings = {
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:' + serverPort,
    apiKey: 'test-key',
    model: 'deepseek-chat',
    targetLang: 'zh-CN',
    sourceLang: 'auto',
    displayMode: 'below',
    translationStyle: 'accent',
    autoTranslateSites: '127.0.0.1',
    excludeSites: '',
    selectionToolbar: true,
    inputTranslation: false,
    concurrency: 2,
    batchCharLimit: 5000,
    batchMaxItems: 12,
    timeoutMs: 8000,
    temperature: 0,
    maxTokens: 4096,
    glossary: '',
    systemPrompt: ''
  };
  await control.eval(
    `(async () => {
      await chrome.storage.local.remove(['dst.cache', 'dst.usage']);
      await chrome.storage.local.set({ 'dst.settings': ${JSON.stringify(testSettings)} });
      return 'ok';
    })()`
  );
  logStep('写入测试设置（本地模拟接口）');

  // 打开演示页面
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const page = await attach(browser, targetId);
  const pageEvents = [];
  browser.onEvent((event) => {
    if (event.sessionId !== page.sessionId) return;
    if (
      event.method === 'Runtime.exceptionThrown' ||
      event.method === 'Runtime.consoleAPICalled' ||
      event.method === 'Log.entryAdded'
    ) {
      pageEvents.push(event);
    }
  });
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: demoUrl });

  await waitFor(() => page.eval('document.readyState === "complete"'), { label: '演示页加载' });
  let count;
  try {
    count = await waitFor(
      () => page.eval('document.querySelectorAll(".dst-translation").length >= 14 ? document.querySelectorAll(".dst-translation").length : 0'),
      { timeout: 30000, label: '整页自动翻译' }
    );
  } catch (error) {
    const pageInfo = await page.eval(`(() => ({
      url: location.href,
      title: document.title,
      host: Boolean(document.getElementById('dst-ui-host')),
      translations: document.querySelectorAll('.dst-translation').length,
      bodyLength: document.body ? document.body.innerText.length : 0
    }))()`);
    const extensionInfo = await control.eval(`(async () => {
      const stored = await chrome.storage.local.get('dst.settings');
      const tabs = await new Promise((resolve) => chrome.tabs.query({}, resolve));
      const tab = tabs.find((item) => item.url && item.url.startsWith(${JSON.stringify(demoUrl)}));
      let state = null;
      let stateError = '';
      if (tab) {
        state = await new Promise((resolve) => {
          chrome.tabs.sendMessage(tab.id, { type: 'DST_GET_PAGE_STATE' }, (value) => {
            stateError = chrome.runtime.lastError ? chrome.runtime.lastError.message : '';
            resolve(value || null);
          });
        });
      }
      return {
        settings: stored['dst.settings'],
        tab: tab ? { id: tab.id, url: tab.url, status: tab.status } : null,
        state,
        stateError
      };
    })()`);
    console.error('页面诊断：', JSON.stringify(pageInfo));
    console.error('扩展诊断：', JSON.stringify(extensionInfo));
    try {
      const mockStats = await (await fetch('http://127.0.0.1:' + serverPort + '/__stats')).json();
      console.error('模拟接口统计：', JSON.stringify(mockStats));
    } catch (e) {
      console.error('模拟接口统计读取失败：' + e.message);
    }
    const relevant = pageEvents.filter((event) => {
      if (event.method === 'Log.entryAdded') return event.params.entry.level === 'error';
      if (event.method === 'Runtime.consoleAPICalled') return event.params.type === 'error';
      return true;
    });
    for (const event of relevant.slice(-12)) {
      console.error('页面事件：', JSON.stringify(event).slice(0, 1200));
    }
    throw error;
  }
  logStep('整页自动翻译完成，共 ' + count + ' 段');

  const pageStateJson = await page.eval(`(() => {
    const nodes = Array.from(document.querySelectorAll('.dst-translation'));
    const links = Array.from(document.querySelectorAll('.dst-translation a'));
    const riverLink = links.find((link) => link.textContent.indexOf('河水') >= 0);
    return {
      count: nodes.length,
      text: nodes.map((node) => node.textContent).join('\\n'),
      linkHref: riverLink ? riverLink.getAttribute('href') : null,
      linkText: riverLink ? riverLink.textContent : null,
      linkCount: links.length,
      buttonText: document.querySelector('button') ? document.querySelector('button').textContent : '',
      preTranslated: nodes.some((node) => node.textContent.includes('const answer')),
      hiddenTranslated: nodes.some((node) => node.textContent.includes('Hidden text')),
      title: document.title
    };
  })()`);
  const pageState = JSON.parse(JSON.stringify(pageStateJson));

  assert.equal(pageState.count, count);
  assert.ok(pageState.text.includes('山间宁静的清晨'), 'h1 translation missing');
  assert.ok(pageState.text.includes('小径从古老的石桥开始'), 'paragraph translation missing');
  assert.ok(pageState.text.includes('尽早出发'), 'list translation missing');
  assert.ok(pageState.text.includes('8.4 公里'), 'table translation missing');
  assert.ok(pageState.buttonText.includes('开始徒步'), 'button translation missing');
  assert.equal(pageState.linkHref, '/guide', 'inline link should be preserved');
  assert.equal(pageState.linkText, '河水', 'inline link text should be translated');
  assert.equal(pageState.preTranslated, false, 'pre/code must not be translated');
  assert.equal(pageState.hiddenTranslated, false, 'hidden text must not be translated');
  results.push('整页双语翻译与行内格式');

  const runtime = await control.eval(`(async () => {
    const tabs = await new Promise((resolve) => chrome.tabs.query({}, resolve));
    const tab = tabs.find((item) => item.url && item.url.startsWith(${JSON.stringify(demoUrl)}));
    if (!tab) return { error: 'tab not found' };
    const badge = await new Promise((resolve) => {
      chrome.action.getBadgeText({ tabId: tab.id }, (value) => resolve(value));
    });
    const state = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { type: 'DST_GET_PAGE_STATE' }, (value) => resolve(value));
    });
    const cache = await chrome.storage.local.get('dst.cache');
    const entries = cache['dst.cache'] && cache['dst.cache'].items ? cache['dst.cache'].items.length : 0;
    return { tabId: tab.id, badge, state, cacheEntries: entries };
  })()`);
  assert.equal(runtime.badge, '译', 'badge should be 译');
  assert.equal(runtime.state.phase, 'translated');
  assert.ok(runtime.state.translated >= 14);
  assert.ok(runtime.cacheEntries >= 10, 'cache should contain translations');
  results.push('徽标 / 页面状态 / 本地缓存');

  await page.eval('window.scrollTo(0, 0)');
  const pageShot = await screenshot(page, path.join(DOCS, 'screenshot-page.png'));
  logStep('已截图：' + path.relative(ROOT, pageShot));

  // 划词翻译（真实选中 + 点击 Shadow DOM 按钮 + 流式端口）
  const selectionInfo = await page.eval(`(() => {
    const paragraph = document.querySelector('.lead');
    const originalText = Array.from(paragraph.childNodes).find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent.includes('A quiet morning')
    );
    const range = document.createRange();
    range.selectNodeContents(originalText || paragraph);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const rect = range.getBoundingClientRect();
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: rect.right, clientY: rect.bottom }));
    return { right: rect.right, bottom: rect.bottom };
  })()`);
  const triggerVisible = await waitFor(
    () =>
      page.eval(`(() => {
        const host = document.getElementById('dst-ui-host');
        const root = host && host.shadowRoot;
        const trigger = root && root.querySelector('.trigger');
        return Boolean(trigger && !trigger.hidden);
      })()`),
    { timeout: 5000, label: '划词按钮' }
  );
  assert.equal(triggerVisible, true);
  const clicked = await page.eval(`(() => {
    const host = document.getElementById('dst-ui-host');
    const root = host && host.shadowRoot;
    const trigger = root && root.querySelector('.trigger');
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`);
  assert.equal(clicked, true);
  const panelState = await waitFor(
    () =>
      page.eval(`(() => {
        const host = document.getElementById('dst-ui-host');
        const root = host && host.shadowRoot;
        if (!root) return null;
        const panel = root.querySelector('.panel');
        const result = root.querySelector('.result');
        if (!panel || panel.hidden || !result) return null;
        if (result.dataset.state !== 'ok') return null;
        return {
          text: result.textContent,
          original: root.querySelector('.orig') ? root.querySelector('.orig').textContent : '',
          open: true
        };
      })()`),
    { timeout: 20000, label: '划词翻译面板' }
  );
  assert.ok(
    panelState.text.includes('山间一个宁静的清晨'),
    'selection translation mismatch: ' + JSON.stringify(panelState)
  );
  results.push('划词按钮 + 流式翻译');
  const panelShot = await screenshot(page, path.join(DOCS, 'screenshot-selection.png'));
  logStep('已截图：' + path.relative(ROOT, panelShot));

  // 恢复原文
  await control.eval(`new Promise((resolve) => chrome.tabs.sendMessage(${runtime.tabId}, { type: 'DST_RESTORE_PAGE' }, resolve))`);
  const restored = await waitFor(
    () => page.eval('document.querySelectorAll(".dst-translation").length === 0 ? true : false'),
    { timeout: 5000, label: '恢复原文' }
  );
  assert.equal(restored, true);
  results.push('恢复原文');

  // 刷新页面，验证缓存命中（不应再请求接口）
  const before = await (await fetch('http://127.0.0.1:' + serverPort + '/__stats')).json();
  await page.send('Page.reload', { ignoreCache: false });
  await waitFor(() => page.eval('document.readyState === "complete"'), { label: '刷新后加载' });
  await waitFor(
    () => page.eval('document.querySelectorAll(".dst-translation").length >= 14 ? true : false'),
    { timeout: 30000, label: '刷新后自动翻译' }
  );
  const after = await (await fetch('http://127.0.0.1:' + serverPort + '/__stats')).json();
  assert.equal(after.requests, before.requests, 'cache hit should not call API again');
  results.push('刷新后缓存命中（0 次新请求）');

  // 更新为展示用配置，截取设置页与弹窗
  await control.eval(
    `chrome.storage.local.set({ 'dst.settings': ${JSON.stringify(
      Object.assign({}, testSettings, {
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        apiKey: 'sk-demo-key',
        autoTranslateSites: '127.0.0.1'
      })
    )} })`
  );

  const optionsUrl = `chrome-extension://${extensionId}/src/options/options.html`;
  const optionsTarget = await browser.send('Target.createTarget', { url: optionsUrl });
  const options = await attach(browser, optionsTarget.targetId);
  await options.send('Page.enable');
  await options.send('Runtime.enable');
  await options.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1500, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => options.eval('document.readyState === "complete"'), { label: '设置页加载' });
  const optionsState = await options.eval(`(() => ({
    baseUrl: document.getElementById('baseUrl').value,
    provider: document.getElementById('provider').value,
    model: document.getElementById('model').value,
    hasKey: document.getElementById('apiKey').value.length > 0,
    save: document.getElementById('saveStatus').textContent
  }))()`);
  assert.equal(optionsState.baseUrl, 'https://api.deepseek.com');
  assert.equal(optionsState.provider, 'deepseek');
  assert.equal(optionsState.hasKey, true);
  await options.send('Page.bringToFront');
  await sleep(600);
  const optionsShot = await screenshot(options, path.join(DOCS, 'screenshot-options.png'));
  logStep('已截图：' + path.relative(ROOT, optionsShot));
  results.push('设置页加载');

  // 弹窗：注入仅用于测试的 tabs.query 兼容层，让弹窗认为演示页是当前活动页
  const popupUrl = `chrome-extension://${extensionId}/src/popup/popup.html`;
  const popupTarget = await browser.send('Target.createTarget', { url: 'about:blank' });
  const popup = await attach(browser, popupTarget.targetId);
  await popup.send('Page.enable');
  await popup.send('Runtime.enable');
  await popup.send('Emulation.setDeviceMetricsOverride', { width: 392, height: 600, deviceScaleFactor: 1, mobile: false });
  await popup.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const demo = {
        id: ${runtime.tabId},
        index: 0,
        windowId: 1,
        active: true,
        highlighted: true,
        pinned: false,
        incognito: false,
        url: ${JSON.stringify(demoUrl)},
        title: 'A Quiet Morning in the Mountains'
      };
      const install = () => {
        if (!globalThis.chrome || !chrome.tabs) return false;
        try {
          chrome.tabs.query = function (query, callback) {
            const result = [demo];
            if (typeof callback === 'function') {
              setTimeout(() => callback(result), 0);
              return undefined;
            }
            return Promise.resolve(result);
          };
          return true;
        } catch (error) {
          return false;
        }
      };
      if (!install()) document.addEventListener('DOMContentLoaded', install, { once: true });
    })();`
  });
  await popup.send('Page.navigate', { url: popupUrl });
  await waitFor(() => popup.eval('document.readyState === "complete"'), { label: '弹窗加载' });
  const popupState = await waitFor(
    async () => {
      const value = await popup.eval(`(() => ({
        status: document.getElementById('pageStatus').textContent,
        button: document.getElementById('togglePage').textContent,
        bannerHidden: document.getElementById('configBanner').hidden,
        model: document.getElementById('footerInfo').textContent
      }))()`);
      if (value && (value.status.includes('已翻译') || value.button.includes('恢复原文'))) return value;
      return null;
    },
    { timeout: 8000, label: '弹窗页面状态' }
  );
  assert.ok(popupState.status.includes('已翻译'), 'popup status: ' + popupState.status);
  assert.equal(popupState.bannerHidden, true);
  await popup.send('Page.bringToFront');
  await sleep(700);
  const popupShot = await screenshot(popup, path.join(DOCS, 'screenshot-popup.png'));
  logStep('已截图：' + path.relative(ROOT, popupShot));
  results.push('弹窗加载');

  console.log('\nE2E 通过：' + results.length + ' 项');
  for (const name of results) console.log('  ✓ ' + name);
}

async function cleanup() {
  try {
    if (browser && browser.ws && browser.ws.readyState === 1) {
      await browser.send('Browser.close').catch(() => {});
    }
  } catch (e) {
    // ignore
  }
  if (browserProcess && !browserProcess.killed) {
    try {
      browserProcess.kill();
    } catch (e) {
      // ignore
    }
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (profileDir) {
    await sleep(300);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch (e) {
      // Windows 可能仍占用文件，忽略
    }
  }
}

(async () => {
  try {
    await run();
    process.exitCode = 0;
  } catch (error) {
    console.error('\nE2E 失败：');
    console.error(error && error.stack ? error.stack : error);
    if (stderrLogPath && fs.existsSync(stderrLogPath)) {
      const copy = path.join(__dirname, 'chrome-stderr.log');
      try {
        fs.copyFileSync(stderrLogPath, copy);
        console.error('\nChrome stderr 已保存：' + copy);
      } catch (e) {
        // ignore
      }
    }
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
})();
