/*
 * 批量翻译编排：缓存、重试、截断拆分、缺失补译、用量统计。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { hashString, hashKey, sleep, toErrorMessage } = DST.utils;
  const { PROMPT_VERSION } = DST;
  const { buildBatchMessages, buildSingleMessages, parseBatchResponse, parseSingleResponse } = DST.prompt;
  const { chatCompletion, DstApiError, isLocalBase } = DST.api;

  const MAX_TEXT_LENGTH = 8000;

  function abortError() {
    const error = new Error('已取消');
    error.name = 'AbortError';
    return error;
  }

  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, ms);
      function onAbort() {
        cleanup();
        reject(abortError());
      }
      function cleanup() {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  function addUsage(total, usage) {
    if (!usage) return total;
    total.prompt_tokens += Number(usage.prompt_tokens) || 0;
    total.completion_tokens += Number(usage.completion_tokens) || 0;
    total.total_tokens += Number(usage.total_tokens) || (Number(usage.prompt_tokens) || 0) + (Number(usage.completion_tokens) || 0);
    return total;
  }

  function emptyUsage() {
    return { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  }

  function cleanStreamOutput(text) {
    return parseSingleResponse(text);
  }

  function createTranslator(deps) {
    const options = deps || {};
    const cache = options.cache;
    const getSettings = options.getSettings;
    const onUsage = options.onUsage || function () {};
    const logger = options.logger || console;

    function assertConfigured(settings) {
      if (!settings.baseUrl) {
        throw new DstApiError('尚未配置接口地址，请到设置中填写 Base URL。', { code: 'NO_BASE_URL' });
      }
      if (!settings.model) {
        throw new DstApiError('尚未配置模型名称，请到设置中填写。', { code: 'NO_MODEL' });
      }
      const local = isLocalBase(settings.baseUrl) || settings.provider === 'ollama' || settings.provider === 'custom';
      if (!settings.apiKey && !local) {
        throw new DstApiError('尚未配置 API Key。请点击扩展图标 → 设置，填写 DeepSeek API Key。', { code: 'NO_API_KEY' });
      }
    }

    function cacheKeyFor(text, settings, targetLang) {
      return hashKey(
        [
          PROMPT_VERSION,
          settings.model,
          settings.baseUrl,
          targetLang,
          hashString(settings.glossary || ''),
          hashString(settings.systemPrompt || ''),
          text
        ].join('\u0001')
      );
    }

    function maxTokensFor(textLength, settings) {
      const needed = Math.ceil(textLength * 1.15) + 512;
      return Math.max(256, Math.min(8192, Math.max(Number(settings.maxTokens) || 2048, needed)));
    }

    /** 单次批量请求（不含重试）。 */
    async function requestBatchOnce(group, ctx, useJsonFormat) {
      const payload = group.map((item) => ({ id: item.pid, text: item.text }));
      const messages = buildBatchMessages({
        items: payload,
        targetLang: ctx.targetLang,
        sourceLang: ctx.settings.sourceLang,
        glossary: ctx.settings.glossary,
        systemPrompt: ctx.settings.systemPrompt,
        context: ctx.context
      });
      const textLength = group.reduce((sum, item) => sum + item.text.length, 0);
      const request = {
        settings: ctx.settings,
        messages,
        stream: false,
        maxTokens: maxTokensFor(textLength, ctx.settings),
        signal: ctx.signal
      };
      if (useJsonFormat) request.responseFormat = { type: 'json_object' };
      const result = await chatCompletion(request);
      if (result.finishReason === 'length') {
        const error = new Error('译文被截断');
        error.code = 'TRUNCATED';
        throw error;
      }
      const parsed = parseBatchResponse(result.text, payload.map((item) => item.id));
      if (!Object.keys(parsed.translations).length && payload.length) {
        throw new DstApiError('模型没有返回可解析的 JSON 译文，已自动重试。', {
          code: 'BAD_FORMAT',
          retryable: true
        });
      }
      return { translations: parsed.translations, usage: result.usage || {}, raw: result.text };
    }

    async function requestBatchWithRetry(group, ctx) {
      let attempt = 0;
      let allowJsonFormat = true;

      while (true) {
        try {
          return await requestBatchOnce(group, ctx, allowJsonFormat);
        } catch (error) {
          if (error && error.name === 'AbortError') throw error;
          if (error && error.code === 'TRUNCATED') throw error;

          // 部分代理不支持 response_format: json_object，去掉该参数再试。
          if (allowJsonFormat && error && error.status === 400) {
            allowJsonFormat = false;
            continue;
          }

          if (!error || !error.retryable || attempt >= 2) throw error;
          const backoff = Math.min(6000, 700 * Math.pow(2, attempt)) + Math.floor(Math.random() * 250);
          const delay = Math.max(backoff, Number(error.retryAfterMs) || 0);
          logger.warn && logger.warn('[深译] 请求失败，准备重试：', error.message, '等待', delay, 'ms');
          await wait(delay, ctx.signal);
          attempt += 1;
        }
      }
    }

    /** 缺失段落单独补译（最多 6 段，避免放大请求）。 */
    async function repairMissing(group, translations, ctx, usage) {
      const missing = group.filter((item) => !Object.prototype.hasOwnProperty.call(translations, item.pid));
      const limit = missing.slice(0, 6);
      for (const item of limit) {
        try {
          const result = await chatCompletion({
            settings: ctx.settings,
            messages: buildSingleMessages({
              text: item.text,
              targetLang: ctx.targetLang,
              sourceLang: ctx.settings.sourceLang,
              glossary: ctx.settings.glossary,
              systemPrompt: ctx.settings.systemPrompt,
              context: ctx.context
            }),
            stream: false,
            maxTokens: maxTokensFor(item.text.length, ctx.settings),
            signal: ctx.signal
          });
          addUsage(usage, result.usage);
          const text = cleanStreamOutput(result.text || '');
          if (text) translations[item.pid] = text;
        } catch (error) {
          if (error && error.name === 'AbortError') throw error;
          logger.warn && logger.warn('[深译] 补译失败：', toErrorMessage(error));
        }
      }
    }

    async function requestGroup(group, ctx, depth) {
      let response;
      try {
        response = await requestBatchWithRetry(group, ctx);
      } catch (error) {
        if (error && error.code === 'TRUNCATED') {
          if (group.length > 1 && depth < 3) {
            const mid = Math.ceil(group.length / 2);
            const left = await requestGroup(group.slice(0, mid), ctx, depth + 1);
            const right = await requestGroup(group.slice(mid), ctx, depth + 1);
            return {
              translations: Object.assign({}, left.translations, right.translations),
              usage: addUsage(addUsage(emptyUsage(), left.usage), right.usage)
            };
          }
          throw new DstApiError('单段文本过长，译文被截断。请缩短内容后重试。', { code: 'TOO_LONG', retryable: false });
        }
        throw error;
      }

      const usage = addUsage(emptyUsage(), response.usage);
      const translations = response.translations;
      await repairMissing(group, translations, ctx, usage);
      return { translations, usage };
    }

    /**
     * 翻译一批段落。
     * @param {{items: Array<{id: string, text: string}>, targetLang?: string, context?: string, signal?: AbortSignal}} params
     */
    async function translateBatch(params) {
      const p = params || {};
      const settings = await getSettings();
      assertConfigured(settings);
      const targetLang = p.targetLang || settings.targetLang;
      const items = (p.items || []).filter((item) => item && String(item.text || '').trim());
      const translations = {};
      const missing = [];
      const pending = [];
      let cachedCount = 0;
      const usage = emptyUsage();

      for (const item of items) {
        const text = String(item.text);
        if (text.length > MAX_TEXT_LENGTH) {
          missing.push(String(item.id));
          continue;
        }
        const key = cacheKeyFor(text, settings, targetLang);
        const hit = await cache.get(key);
        if (typeof hit === 'string') {
          translations[String(item.id)] = hit;
          cachedCount += 1;
        } else {
          pending.push({ id: String(item.id), text, key });
        }
      }

      if (pending.length) {
        const ctx = { settings, targetLang, context: p.context, signal: p.signal };
        const group = pending.map((item, index) => ({ pid: String(index + 1), id: item.id, text: item.text, key: item.key }));
        const result = await requestGroup(group, ctx, 0);
        addUsage(usage, result.usage);
        for (const item of group) {
          const value = result.translations[item.pid];
          if (typeof value === 'string') {
            translations[item.id] = value;
            await cache.set(item.key, value);
          } else {
            missing.push(item.id);
          }
        }
        await cache.flush();
      }

      if (usage.total_tokens || usage.prompt_tokens || usage.completion_tokens) {
        try {
          await onUsage(usage);
        } catch (e) {
          // 统计失败不影响翻译
        }
      }

      return {
        translations,
        missing: Array.from(new Set(missing)),
        cached: cachedCount,
        usage
      };
    }

    /**
     * 流式翻译单段文本。
     * @returns {Promise<{text: string, cached: boolean, usage: object}>}
     */
    async function translateText(params) {
      const p = params || {};
      const settings = await getSettings();
      assertConfigured(settings);
      const targetLang = p.targetLang || settings.targetLang;
      const text = String(p.text == null ? '' : p.text);
      if (!text.trim()) throw new DstApiError('没有可翻译的文本。', { code: 'EMPTY_INPUT' });
      if (text.length > MAX_TEXT_LENGTH) {
        throw new DstApiError(`文本过长（${text.length} 字），请控制在 ${MAX_TEXT_LENGTH} 字以内或分段翻译。`, {
          code: 'TOO_LONG'
        });
      }

      const key = cacheKeyFor(text, settings, targetLang);
      const cached = await cache.get(key);
      if (typeof cached === 'string') {
        return { text: cached, cached: true, usage: emptyUsage() };
      }

      const messages = buildSingleMessages({
        text,
        targetLang,
        sourceLang: settings.sourceLang,
        glossary: settings.glossary,
        systemPrompt: settings.systemPrompt,
        context: p.context
      });

      let streamed = '';
      const result = await chatCompletion({
        settings,
        messages,
        stream: true,
        maxTokens: maxTokensFor(text.length, settings),
        signal: p.signal,
        onDelta: (delta) => {
          streamed += delta;
          if (p.onDelta) p.onDelta(delta, streamed);
        },
        onReasoning: p.onReasoning
      });
      const finalText = cleanStreamOutput(result.text || streamed);
      if (!finalText) {
        throw new DstApiError('模型返回了空译文，请稍后再试。', { code: 'EMPTY', retryable: true });
      }
      await cache.set(key, finalText);
      await cache.flush();
      if (result.usage) {
        try {
          await onUsage(addUsage(emptyUsage(), result.usage));
        } catch (e) {
          // ignore
        }
      }
      return { text: finalText, cached: false, usage: result.usage || emptyUsage() };
    }

    return {
      translateBatch,
      translateText,
      cacheKeyFor,
      assertConfigured
    };
  }

  DST.translator = { createTranslator, MAX_TEXT_LENGTH };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
