/*
 * DeepSeek / OpenAI 兼容 Chat Completions 客户端。
 * 仅依赖 fetch，可在 Service Worker 与 Node 测试中使用。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { chatEndpoint, toErrorMessage } = DST.utils;
  const { createSseParser } = DST.sse;

  class DstApiError extends Error {
    constructor(message, options) {
      super(message);
      this.name = 'DstApiError';
      const opts = options || {};
      this.status = opts.status || 0;
      this.code = opts.code || '';
      this.retryable = Boolean(opts.retryable);
      this.retryAfterMs = opts.retryAfterMs || 0;
      this.detail = opts.detail || '';
    }
  }

  function parseErrorDetail(bodyText) {
    const text = String(bodyText || '').trim();
    if (!text) return '';
    try {
      const data = JSON.parse(text);
      const err = data && data.error;
      if (err && typeof err === 'object' && err.message) return String(err.message);
      if (err && typeof err === 'string') return err;
      if (data && data.message) return String(data.message);
    } catch (e) {
      // 非 JSON 错误页
    }
    return text.replace(/\s+/g, ' ').slice(0, 300);
  }

  function friendlyStatusMessage(status, detail) {
    const suffix = detail ? '：' + detail : '';
    if (status === 400) return '请求格式有误（400）' + suffix;
    if (status === 401) return 'API Key 无效或已过期（401），请到设置中检查' + suffix;
    if (status === 402) return '账户余额不足（402），请检查 DeepSeek 账户余额' + suffix;
    if (status === 403) return '没有权限访问该模型（403）' + suffix;
    if (status === 404) return '接口地址或模型不存在（404），请检查 Base URL 与模型名' + suffix;
    if (status === 422) return '请求参数不被支持（422）' + suffix;
    if (status === 429) return '请求过于频繁或额度受限（429），请稍后再试' + suffix;
    if (status >= 500) return `翻译服务暂时不可用（${status}），请稍后再试` + suffix;
    return `请求失败（${status}）` + suffix;
  }

  function retryableStatus(status) {
    return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
  }

  function isLocalBase(baseUrl) {
    return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(String(baseUrl || ''));
  }

  function supportsTemperature(model) {
    return !/reasoner|thinking|o1|o3/i.test(String(model || ''));
  }

  function parseRetryAfter(headerValue) {
    if (!headerValue) return 0;
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(15000, seconds * 1000);
    const date = Date.parse(headerValue);
    if (Number.isFinite(date)) return Math.min(15000, Math.max(0, date - Date.now()));
    return 0;
  }

  /**
   * 发起一次 Chat Completions 请求。
   * @param {object} params
   * @param {object} params.settings 使用 baseUrl/apiKey/model/timeoutMs 等
   * @param {Array} params.messages
   * @param {boolean} [params.stream]
   * @param {AbortSignal} [params.signal]
   * @param {number} [params.maxTokens]
   * @param {number} [params.temperature]
   * @param {object} [params.responseFormat]
   * @param {AbortSignal} [params.signal]
   * @param {(delta: string, full: string) => void} [params.onDelta]
   * @param {(delta: string) => void} [params.onReasoning]
   * @returns {Promise<{text: string, finishReason: string, usage: object, model: string}>}
   */
  async function chatCompletion(params) {
    const p = params || {};
    const settings = p.settings || {};
    const endpoint = chatEndpoint(settings.baseUrl);
    if (!endpoint) {
      throw new DstApiError('尚未填写接口地址，请到设置中配置 Base URL。', { code: 'NO_BASE_URL' });
    }

    const controller = new AbortController();
    let timedOut = false;
    let timer = null;
    const timeoutMs = Math.max(10000, Number(settings.timeoutMs) || 90000);

    function bumpTimeout() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    }

    const external = p.signal;
    const onExternalAbort = () => controller.abort();
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onExternalAbort, { once: true });
    }

    const headers = { 'Content-Type': 'application/json' };
    if (settings.apiKey) headers.Authorization = 'Bearer ' + settings.apiKey;

    const body = {
      model: settings.model || 'deepseek-chat',
      messages: p.messages || [],
      stream: Boolean(p.stream),
      max_tokens: Math.max(16, Number(p.maxTokens || settings.maxTokens) || 4096)
    };
    if (supportsTemperature(settings.model) && Number.isFinite(Number(p.temperature != null ? p.temperature : settings.temperature))) {
      body.temperature = Number(p.temperature != null ? p.temperature : settings.temperature);
    }
    if (p.responseFormat) body.response_format = p.responseFormat;

    bumpTimeout();
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      });
    } catch (error) {
      cleanup();
      if (external && external.aborted) throw abortError();
      if (timedOut) {
        throw new DstApiError(`请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络或接口地址。`, {
          code: 'TIMEOUT',
          retryable: true
        });
      }
      throw new DstApiError('网络请求失败：' + toErrorMessage(error) + '。请检查网络、接口地址或代理设置。', {
        code: 'NETWORK',
        retryable: true
      });
    }

    function cleanup() {
      if (timer) clearTimeout(timer);
      timer = null;
      if (external) external.removeEventListener('abort', onExternalAbort);
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = parseErrorDetail(await response.text());
      } catch (e) {
        detail = '';
      }
      cleanup();
      if (external && external.aborted) throw abortError();
      if (timedOut) {
        throw new DstApiError('请求超时，请稍后再试。', { code: 'TIMEOUT', retryable: true });
      }
      const status = response.status;
      throw new DstApiError(friendlyStatusMessage(status, detail), {
        status,
        code: 'HTTP_' + status,
        retryable: retryableStatus(status),
        retryAfterMs: parseRetryAfter(response.headers && response.headers.get('retry-after')),
        detail
      });
    }

    const contentType = String((response.headers && response.headers.get('content-type')) || '').toLowerCase();
    const wantsStream = Boolean(p.stream);

    if (wantsStream && !contentType.includes('application/json')) {
      let text = '';
      let finishReason = '';
      let usage = {};
      const parser = createSseParser((event) => {
        bumpTimeout();
        if (event.error) {
          const message = event.error.message || JSON.stringify(event.error);
          throw new DstApiError('流式响应出错：' + message, { retryable: true });
        }
        if (event.content) {
          text += event.content;
          if (p.onDelta) p.onDelta(event.content, text);
        }
        if (event.reasoning && p.onReasoning) p.onReasoning(event.reasoning);
        if (event.finishReason) finishReason = event.finishReason;
        if (event.usage) usage = event.usage;
      });

      try {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bumpTimeout();
          parser.push(decoder.decode(value, { stream: true }));
        }
        parser.push(decoder.decode());
        parser.flush();
      } catch (error) {
        cleanup();
        if (external && external.aborted) throw abortError();
        if (timedOut) {
          throw new DstApiError('流式响应超时，请稍后再试。', { code: 'TIMEOUT', retryable: true });
        }
        if (error instanceof DstApiError) throw error;
        throw new DstApiError('读取流式响应失败：' + toErrorMessage(error), { code: 'STREAM', retryable: true });
      }
      cleanup();
      if (!text.trim()) {
        throw new DstApiError('模型返回了空内容，请检查模型名称或稍后重试。', { code: 'EMPTY', retryable: true });
      }
      return { text, finishReason, usage, model: body.model };
    }

    let payloadText = '';
    try {
      payloadText = await response.text();
    } catch (error) {
      cleanup();
      if (external && external.aborted) throw abortError();
      throw new DstApiError('读取响应失败：' + toErrorMessage(error), { code: 'READ', retryable: true });
    }
    cleanup();

    let data;
    try {
      data = JSON.parse(payloadText);
    } catch (error) {
      throw new DstApiError('接口返回了无法解析的内容，请确认 Base URL 指向 OpenAI 兼容接口。', {
        code: 'BAD_JSON',
        retryable: false,
        detail: payloadText.slice(0, 200)
      });
    }
    if (data && data.error) {
      const message = typeof data.error === 'string' ? data.error : data.error.message || JSON.stringify(data.error);
      throw new DstApiError('接口返回错误：' + message, { code: 'API_ERROR', retryable: true, detail: message });
    }

    const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
    const message = (choice && choice.message) || {};
    const text = typeof message.content === 'string' ? message.content : '';
    const finishReason = (choice && choice.finish_reason) || '';
    if (!text.trim() && finishReason !== 'length') {
      throw new DstApiError('模型返回了空内容，请检查模型名称或稍后重试。', { code: 'EMPTY', retryable: true });
    }
    return {
      text,
      finishReason,
      usage: data.usage || {},
      model: data.model || body.model
    };
  }

  function abortError() {
    const error = new Error('已取消');
    error.name = 'AbortError';
    return error;
  }

  /** 用一条极短的请求验证密钥、地址与模型是否可用。 */
  async function testConnection(settings, overrides) {
    const started = Date.now();
    const merged = Object.assign({}, settings, overrides || {});
    const result = await chatCompletion({
      settings: merged,
      messages: [
        { role: 'system', content: 'You are a connectivity test.' },
        { role: 'user', content: 'Reply with exactly: OK' }
      ],
      stream: false,
      maxTokens: 16,
      temperature: 0
    });
    return {
      ok: true,
      latencyMs: Date.now() - started,
      model: result.model,
      sample: DST.utils.truncate((result.text || '').trim(), 80),
      usage: result.usage
    };
  }

  DST.api = {
    chatCompletion,
    testConnection,
    DstApiError,
    isLocalBase,
    supportsTemperature,
    friendlyStatusMessage,
    parseErrorDetail
  };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
