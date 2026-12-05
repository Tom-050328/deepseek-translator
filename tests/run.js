/*
 * 纯逻辑单元测试（无第三方依赖）：
 *   node tests/run.js
 */
'use strict';

const path = require('path');
const assert = require('assert/strict');

const ROOT = path.resolve(__dirname, '..');
function load(rel) {
  return require(path.join(ROOT, rel));
}

load('src/shared/constants.js');
load('src/shared/utils.js');
load('src/shared/markers.js');
load('src/shared/prompt.js');
load('src/shared/batcher.js');
load('src/shared/sse.js');
load('src/background/cache.js');
load('src/background/api.js');
load('src/background/translator.js');

const DST = globalThis.DST;
const { utils, markers, prompt, batcher, sse, cache: cacheModule, api, translator: translatorModule } = DST;

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  \u2713 ' + name);
  } catch (error) {
    failures.push({ name, error });
    console.error('  \u2717 ' + name);
    console.error(String((error && error.stack) || error).replace(/^/gm, '      '));
  }
}

function memoryStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      const keys = typeof key === 'string' ? [key] : Array.isArray(key) ? key : Object.keys(key || {});
      const out = {};
      for (const k of keys) if (Object.prototype.hasOwnProperty.call(data, k)) out[k] = data[k];
      return out;
    },
    async set(value) {
      Object.assign(data, value);
    }
  };
}

function jsonResponse(obj, status, headers) {
  const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
  const map = Object.assign({ 'content-type': 'application/json' }, headers || {});
  return {
    ok: (status || 200) >= 200 && (status || 200) < 300,
    status: status || 200,
    headers: { get: (name) => map[String(name).toLowerCase()] || null },
    text: async () => text,
    json: async () => JSON.parse(text),
    body: null
  };
}

function installFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null });
    return handler(url, init, calls.length);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    }
  };
}

function extractBatchPayload(body) {
  const messages = (body && body.messages) || [];
  const user = messages.length ? String(messages[messages.length - 1].content) : '';
  const marker = 'Segments to translate (JSON object, keys are segment ids):\n';
  const start = user.indexOf(marker);
  if (start < 0) return null;
  const rest = user.slice(start + marker.length);
  const end = rest.indexOf('\n\nOutput:');
  const raw = end >= 0 ? rest.slice(0, end) : rest;
  return JSON.parse(raw);
}

function makeTranslator(options) {
  const opts = options || {};
  const storage = memoryStorage();
  const cache = cacheModule.createTranslationCache({ storage, limit: 100 });
  const settings = utils.normalizeSettings(
    Object.assign({}, DST.DEFAULTS, {
      apiKey: 'test-key',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      temperature: 0,
      maxTokens: 1024,
      batchCharLimit: 10000,
      batchMaxItems: 30
    }, opts.settings || {})
  );
  const usageRecords = [];
  const translator = translatorModule.createTranslator({
    cache,
    getSettings: async () => settings,
    onUsage: async (usage) => usageRecords.push(usage),
    logger: { warn() {} }
  });
  return { translator, cache, settings, usageRecords, storage };
}

async function run() {
  console.log('\n[utils]');
  await test('hashString deterministic and distinct', () => {
    assert.equal(utils.hashString('hello'), utils.hashString('hello'));
    assert.notEqual(utils.hashString('hello'), utils.hashString('hello!'));
    assert.equal(typeof utils.hashKey('hello'), 'string');
  });

  await test('normalizeBaseUrl variants', () => {
    assert.equal(utils.normalizeBaseUrl('https://api.deepseek.com/'), 'https://api.deepseek.com');
    assert.equal(utils.normalizeBaseUrl('api.deepseek.com/v1/'), 'https://api.deepseek.com/v1');
    assert.equal(utils.normalizeBaseUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1');
    assert.equal(utils.normalizeBaseUrl('https://x.dev/v1/chat/completions'), 'https://x.dev/v1');
    assert.equal(utils.normalizeBaseUrl(''), '');
  });

  await test('chatEndpoint', () => {
    assert.equal(utils.chatEndpoint('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
    assert.equal(utils.chatEndpoint('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(utils.chatEndpoint(''), '');
  });

  await test('siteMatches domain and path rules', () => {
    assert.equal(utils.siteMatches('example.com', 'https://example.com/a'), true);
    assert.equal(utils.siteMatches('example.com', 'https://sub.example.com/a'), true);
    assert.equal(utils.siteMatches('example.com', 'https://notexample.com'), false);
    assert.equal(utils.siteMatches('*.example.com', 'https://a.example.com/x'), true);
    assert.equal(utils.siteMatches('*.example.com', 'https://example.com/x'), true);
    assert.equal(utils.siteMatches('example.com/admin*', 'https://example.com/admin/users'), true);
    assert.equal(utils.siteMatches('example.com/admin*', 'https://example.com/blog'), false);
    assert.equal(utils.siteMatches('*', 'https://anything.test/x'), true);
    assert.equal(utils.matchSiteList('# comment\nexample.com\nfoo.test', 'https://foo.test/a'), true);
  });

  await test('normalizeSettings fills, clamps and trims', () => {
    const s = utils.normalizeSettings({
      targetLang: 'xx',
      displayMode: 'nope',
      concurrency: 99,
      batchCharLimit: 1,
      batchMaxItems: '7',
      maxTokens: 99999,
      temperature: 5,
      apiKey: '  sk-1  ',
      baseUrl: 'api.deepseek.com/'
    });
    assert.equal(s.targetLang, DST.DEFAULTS.targetLang);
    assert.equal(s.displayMode, 'below');
    assert.equal(s.concurrency, 4);
    assert.equal(s.batchCharLimit, 500);
    assert.equal(s.batchMaxItems, 7);
    assert.equal(s.maxTokens, 8192);
    assert.equal(s.temperature, 2);
    assert.equal(s.apiKey, 'sk-1');
    assert.equal(s.baseUrl, 'https://api.deepseek.com');
  });

  await test('isBoringText ignores urls, numbers, symbols', () => {
    assert.equal(utils.isBoringText('https://example.com/x'), true);
    assert.equal(utils.isBoringText('12345'), true);
    assert.equal(utils.isBoringText('!!! ???'), true);
    assert.equal(utils.isBoringText('hello'), false);
    assert.equal(utils.isBoringText('你好'), false);
  });

  console.log('\n[markers]');
  await test('parse nested markers', () => {
    const parsed = markers.parseMarkedText('A {{0}}bold {{1}}link{{/1}}{{/0}} Z');
    assert.equal(parsed.valid, true);
    assert.deepEqual(parsed.tagIds, ['0', '1']);
    assert.equal(
      parsed.tokens.filter((t) => t.type === 'text').map((t) => t.value).join('|'),
      'A |bold |link| Z'
    );
  });

  await test('invalid markers fall back', () => {
    assert.equal(markers.parseMarkedText('{{0}}x').valid, false);
    assert.equal(markers.parseMarkedText('{{0}}x{{/1}}').valid, false);
    assert.equal(markers.parseMarkedText('x{{/0}}').valid, false);
  });

  await test('sanitizeModelText removes html tags and entities', () => {
    assert.equal(markers.sanitizeModelText('<b>Hello</b> &amp; <i>bye</i>'), 'Hello & bye');
    assert.equal(markers.sanitizeModelText('```json\n"hi"\n```'), '"hi"');
    assert.equal(markers.stripMarkers('{{0}}a{{/0}}'), 'a');
  });

  console.log('\n[batcher]');
  await test('split into batches respects both limits', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ id: String(i + 1), text: 'x'.repeat(100) }));
    const batches = batcher.splitIntoBatches(items, { maxChars: 350, maxItems: 3 });
    assert.ok(batches.length >= 3);
    for (const batch of batches) {
      assert.ok(batch.length <= 3);
      const chars = batch.reduce((sum, item) => sum + item.text.length, 0);
      assert.ok(chars <= 350 || batch.length === 1);
    }
  });

  await test('split skips empty and keeps oversized alone', () => {
    const items = [{ id: '1', text: '' }, { id: '2', text: 'x'.repeat(5000) }, { id: '3', text: 'hi' }];
    const batches = batcher.splitIntoBatches(items, { maxChars: 400, maxItems: 5 });
    assert.equal(batches.length, 2);
    assert.equal(batches[0][0].id, '2');
    assert.equal(batches[1][0].id, '3');
  });

  console.log('\n[prompt]');
  await test('parse glossary formats', () => {
    const entries = prompt.parseGlossary('API => 接口\ntoken=令牌\nDeepSeek：深度求索\nfoo\tbar\nbad line');
    assert.equal(entries.length, 4);
    assert.equal(entries[0].target, '接口');
    assert.equal(entries[1].target, '令牌');
    assert.equal(entries[2].target, '深度求索');
    assert.equal(entries[3].target, 'bar');
  });

  await test('batch prompt contains target, markers and payload', () => {
    const messages = prompt.buildBatchMessages({
      items: [{ id: '1', text: 'Hello {{0}}world{{/0}}' }],
      targetLang: 'zh-CN',
      glossary: 'API => 接口'
    });
    assert.equal(messages.length, 2);
    const user = messages[1].content;
    assert.ok(user.includes('Simplified Chinese'));
    assert.ok(user.includes('{{0}}'));
    assert.ok(user.includes('API => 接口'));
    assert.ok(user.includes('{"1":"Hello {{0}}world{{/0}}"}'));
  });

  await test('parse batch response: plain/fenced/prose/array', () => {
    assert.deepEqual(prompt.parseBatchResponse('{"1":"你好","2":"世界"}', ['1', '2']).translations, {
      1: '你好',
      2: '世界'
    });
    assert.deepEqual(prompt.parseBatchResponse('```json\n{"1":"你好"}\n```', ['1']).translations, { 1: '你好' });
    assert.deepEqual(prompt.parseBatchResponse('Here you go: {"1":"你好"} hope it helps', ['1']).translations, {
      1: '你好'
    });
    assert.deepEqual(prompt.parseBatchResponse('[{"id":"1","translation":"你好"}]', ['1']).translations, { 1: '你好' });
    assert.deepEqual(prompt.parseBatchResponse('"1": "你好", "2": "世界"', ['1', '2']).translations, {
      1: '你好',
      2: '世界'
    });
  });

  await test('parse batch response reports missing ids', () => {
    const result = prompt.parseBatchResponse('{"1":"你好"}', ['1', '2']);
    assert.deepEqual(result.missing, ['2']);
  });

  await test('cleanValue strips single pair of wrapping quotes', () => {
    assert.equal(prompt.cleanValue('"你好"'), '你好');
    assert.equal(prompt.cleanValue('"Hello," she said'), '"Hello," she said');
  });

  await test('single prompt and output cleanup', () => {
    const messages = prompt.buildSingleMessages({ text: 'Hello', targetLang: 'ja' });
    assert.ok(messages[1].content.includes('Japanese'));
    assert.equal(prompt.parseSingleResponse('```\nこんにちは\n```'), 'こんにちは');
    assert.equal(prompt.parseSingleResponse('"こんにちは"'), 'こんにちは');
  });

  console.log('\n[sse]');
  await test('SSE parser handles split chunks, deltas and DONE', () => {
    const deltas = [];
    let finish = '';
    let done = false;
    let usage = null;
    const parser = sse.createSseParser((event) => {
      if (event.content) deltas.push(event.content);
      if (event.finishReason) finish = event.finishReason;
      if (event.done) done = true;
      if (event.usage) usage = event.usage;
    });
    parser.push('data: {"choices":[{"delta":{"content":"你"}}]}\n\n');
    parser.push('data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}],"usage":{"total_tokens":3}}');
    parser.push('\n\ndata: [DONE]\n\n');
    parser.flush();
    assert.equal(deltas.join(''), '你好');
    assert.equal(finish, 'stop');
    assert.equal(done, true);
    assert.equal(usage.total_tokens, 3);
  });

  await test('SSE parser reports errors and reasoning', () => {
    const events = [];
    const parser = sse.createSseParser((event) => events.push(event));
    parser.push('data: {"choices":[{"delta":{"reasoning_content":"think"}}]}\n\n');
    parser.push('data: {"error":{"message":"bad"}}\n\n');
    parser.flush();
    assert.equal(events[0].reasoning, 'think');
    assert.equal(events[1].error.message, 'bad');
  });

  console.log('\n[cache]');
  await test('cache set/get/flush/persist', async () => {
    const storage = memoryStorage();
    const cache = cacheModule.createTranslationCache({ storage, limit: 10 });
    await cache.set('k1', 'v1');
    await cache.flush();
    assert.equal(await cache.get('k1'), 'v1');
    const cache2 = cacheModule.createTranslationCache({ storage, limit: 10 });
    assert.equal(await cache2.get('k1'), 'v1');
    const stats = await cache2.stats();
    assert.equal(stats.count, 1);
  });

  await test('cache evicts oldest beyond limit', async () => {
    const storage = memoryStorage();
    const cache = cacheModule.createTranslationCache({ storage, limit: 2 });
    await cache.set('a', '1');
    await cache.set('b', '2');
    await cache.set('c', '3');
    assert.equal(await cache.get('a'), null);
    assert.equal(await cache.get('b'), '2');
    assert.equal(await cache.get('c'), '3');
  });

  await test('cache clear', async () => {
    const storage = memoryStorage();
    const cache = cacheModule.createTranslationCache({ storage, limit: 10 });
    await cache.set('a', '1');
    await cache.clear();
    assert.equal(await cache.get('a'), null);
  });

  console.log('\n[api]');
  await test('non-stream chat completion and friendly 401', async () => {
    const ok = installFetch(async () =>
      jsonResponse({
        model: 'deepseek-chat',
        choices: [{ message: { content: '你好' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
      })
    );
    try {
      const result = await api.chatCompletion({
        settings: { baseUrl: 'https://api.deepseek.com', apiKey: 'k', model: 'deepseek-chat', timeoutMs: 5000 },
        messages: [{ role: 'user', content: 'hi' }]
      });
      assert.equal(result.text, '你好');
      assert.equal(result.finishReason, 'stop');
      assert.equal(result.usage.total_tokens, 12);
    } finally {
      ok.restore();
    }

    const bad = installFetch(async () => jsonResponse({ error: { message: 'Authentication Fails' } }, 401));
    try {
      await assert.rejects(
        () =>
          api.chatCompletion({
            settings: { baseUrl: 'https://api.deepseek.com', apiKey: 'bad', model: 'deepseek-chat', timeoutMs: 5000 },
            messages: []
          }),
        (error) => error instanceof api.DstApiError && error.status === 401 && /API Key/.test(error.message)
      );
    } finally {
      bad.restore();
    }
  });

  await test('streaming chat completion invokes onDelta', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
    ];
    const stream = new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      }
    });
    const installed = installFetch(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'text/event-stream' },
      body: stream,
      text: async () => ''
    }));
    try {
      const deltas = [];
      const result = await api.chatCompletion({
        settings: { baseUrl: 'https://api.deepseek.com', apiKey: 'k', model: 'deepseek-chat', timeoutMs: 5000 },
        messages: [{ role: 'user', content: 'hi' }],
        stream: true,
        onDelta: (delta) => deltas.push(delta)
      });
      assert.equal(result.text, '你好');
      assert.equal(deltas.join(''), '你好');
    } finally {
      installed.restore();
    }
  });

  console.log('\n[translator]');
  await test('translate batch, auth header, cache hit', async () => {
    const seen = [];
    const installed = installFetch(async (url, init, count) => {
      const body = JSON.parse(init.body);
      seen.push({ url, auth: init.headers.Authorization, body });
      const payload = extractBatchPayload(body);
      const out = {};
      for (const key of Object.keys(payload)) out[key] = '译:' + payload[key];
      return jsonResponse({
        choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 }
      });
    });
    try {
      const { translator, usageRecords } = makeTranslator();
      const first = await translator.translateBatch({
        items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'World' }],
        targetLang: 'zh-CN'
      });
      assert.equal(first.translations.a, '译:Hello');
      assert.equal(first.translations.b, '译:World');
      assert.equal(first.cached, 0);
      assert.equal(seen.length, 1);
      assert.equal(seen[0].url, 'https://api.deepseek.com/chat/completions');
      assert.equal(seen[0].auth, 'Bearer test-key');
      assert.deepEqual(seen[0].body.response_format, { type: 'json_object' });
      assert.equal(seen[0].body.model, 'deepseek-chat');
      assert.equal(usageRecords.length, 1);
      assert.equal(usageRecords[0].total_tokens, 40);

      const second = await translator.translateBatch({
        items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'World' }],
        targetLang: 'zh-CN'
      });
      assert.equal(second.cached, 2);
      assert.equal(seen.length, 1);
    } finally {
      installed.restore();
    }
  });

  await test('missing segment is repaired individually', async () => {
    let calls = 0;
    const installed = installFetch(async (url, init) => {
      calls += 1;
      const body = JSON.parse(init.body);
      const payload = extractBatchPayload(body);
      if (payload) {
        return jsonResponse({
          choices: [{ message: { content: JSON.stringify({ 1: '只返回第一段' }) }, finish_reason: 'stop' }]
        });
      }
      return jsonResponse({ choices: [{ message: { content: '补译完成' }, finish_reason: 'stop' }] });
    });
    try {
      const { translator } = makeTranslator();
      const result = await translator.translateBatch({
        items: [{ id: 'x', text: 'One' }, { id: 'y', text: 'Two' }],
        targetLang: 'zh-CN'
      });
      assert.equal(result.translations.x, '只返回第一段');
      assert.equal(result.translations.y, '补译完成');
      assert.deepEqual(result.missing, []);
      assert.equal(calls, 2);
    } finally {
      installed.restore();
    }
  });

  await test('retries 429 with Retry-After then succeeds', async () => {
    let calls = 0;
    const installed = installFetch(async () => {
      calls += 1;
      if (calls === 1) {
        return jsonResponse({ error: { message: 'rate limited' } }, 429, { 'retry-after': '0' });
      }
      return jsonResponse({ choices: [{ message: { content: '{"1":"好"}' }, finish_reason: 'stop' }] });
    });
    try {
      const { translator } = makeTranslator();
      const result = await translator.translateBatch({ items: [{ id: 'a', text: 'Hi' }], targetLang: 'zh-CN' });
      assert.equal(result.translations.a, '好');
      assert.equal(calls, 2);
    } finally {
      installed.restore();
    }
  });

  await test('truncated output is split and merged', async () => {
    let calls = 0;
    const installed = installFetch(async (url, init) => {
      calls += 1;
      const body = JSON.parse(init.body);
      const payload = extractBatchPayload(body);
      if (calls === 1) {
        return jsonResponse({ choices: [{ message: { content: '' }, finish_reason: 'length' }] });
      }
      const out = {};
      for (const key of Object.keys(payload)) out[key] = 'TL:' + payload[key].slice(0, 4);
      return jsonResponse({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }] });
    });
    try {
      const { translator } = makeTranslator();
      const result = await translator.translateBatch({
        items: [
          { id: 'a', text: 'alpha text' },
          { id: 'b', text: 'beta text' }
        ],
        targetLang: 'zh-CN'
      });
      assert.equal(result.missing.length, 0);
      assert.equal(calls, 3); // 1 truncated + 2 halves
      assert.equal(result.translations.a, 'TL:alph');
      assert.equal(result.translations.b, 'TL:beta');
    } finally {
      installed.restore();
    }
  });

  await test('401 surfaces friendly message', async () => {
    const installed = installFetch(async () => jsonResponse({ error: { message: 'Authentication Fails' } }, 401));
    try {
      const { translator } = makeTranslator();
      await assert.rejects(
        () => translator.translateBatch({ items: [{ id: 'a', text: 'Hi' }] }),
        (error) => /API Key/.test(error.message) && error.status === 401
      );
    } finally {
      installed.restore();
    }
  });

  await test('missing API key is rejected before network', async () => {
    const installed = installFetch(async () => {
      throw new Error('should not fetch');
    });
    try {
      const { translator } = makeTranslator({ settings: { apiKey: '', provider: 'deepseek' } });
      await assert.rejects(
        () => translator.translateBatch({ items: [{ id: 'a', text: 'Hi' }] }),
        (error) => /API Key/.test(error.message)
      );
    } finally {
      installed.restore();
    }
  });

  await test('stream text uses cache and parses output', async () => {
    const installed = installFetch(async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"你好"},"finish_reason":"stop"}]}\n\n'));
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        }
      });
      return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: stream, text: async () => '' };
    });
    try {
      const { translator } = makeTranslator();
      const deltas = [];
      const first = await translator.translateText({
        text: 'Hello',
        targetLang: 'zh-CN',
        onDelta: (delta) => deltas.push(delta)
      });
      assert.equal(first.text, '你好');
      assert.equal(first.cached, false);
      assert.equal(deltas.join(''), '你好');
      const second = await translator.translateText({ text: 'Hello', targetLang: 'zh-CN' });
      assert.equal(second.cached, true);
      assert.equal(second.text, '你好');
    } finally {
      installed.restore();
    }
  });

  console.log(`\n${passed} passed, ${failures.length} failed\n`);
  if (failures.length) {
    for (const failure of failures) console.error('FAILED: ' + failure.name);
    process.exitCode = 1;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
