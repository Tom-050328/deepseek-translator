/*
 * 通用工具函数（无 DOM 依赖，可在 Node 中测试）。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { DEFAULTS, LANGUAGES } = DST;

  /** cyrb53：快速、稳定的 53 位字符串哈希（缓存键用，无需加密强度）。 */
  function hashString(str, seed) {
    let h1 = 0xdeadbeef ^ (seed || 0);
    let h2 = 0x41c6ce57 ^ (seed || 0);
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }

  function hashKey(str) {
    return hashString(str).toString(36) + '-' + str.length.toString(36);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampInt(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return clamp(Math.round(n), min, max);
  }

  function clampFloat(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return clamp(n, min, max);
  }

  function debounce(fn, wait) {
    let timer = null;
    function debounced() {
      const args = arguments;
      const self = this;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(self, args);
      }, wait);
    }
    debounced.cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    debounced.flush = function () {
      if (timer) {
        clearTimeout(timer);
        timer = null;
        fn.apply(this, arguments);
      }
    };
    return debounced;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  function formatNumber(n) {
    const value = Number(n) || 0;
    try {
      return new Intl.NumberFormat('zh-CN').format(value);
    } catch (e) {
      return String(value);
    }
  }

  function truncate(text, max) {
    const s = String(text == null ? '' : text);
    if (s.length <= max) return s;
    return s.slice(0, Math.max(0, max - 1)) + '…';
  }

  function hasLetters(text) {
    return /[\p{L}]/u.test(String(text || ''));
  }

  /** 纯数字、纯符号、URL、邮箱等无需调用接口的文本。 */
  function isBoringText(text) {
    const t = String(text || '').trim();
    if (!t) return true;
    if (!hasLetters(t)) return true;
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(t)) return true;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return true;
    if (/^[\d\s.,:;+\-–—/\\()[\]{}%°'"#&*=_|~<>]+$/.test(t)) return true;
    return false;
  }

  function normalizeBaseUrl(input) {
    let url = String(input == null ? '' : input).trim();
    if (!url) return '';
    url = url.replace(/\s+/g, '');
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
      const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(url);
      url = (isLocal ? 'http://' : 'https://') + url;
    }
    url = url.replace(/\/+$/, '');
    url = url.replace(/\/chat\/completions$/i, '');
    return url;
  }

  function chatEndpoint(baseUrl) {
    const base = normalizeBaseUrl(baseUrl);
    if (!base) return '';
    return base + '/chat/completions';
  }

  function isHttpUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  /**
   * 站点规则匹配。支持：
   *   example.com        匹配该域名及其子域
   *   *.example.com      匹配子域（含 example.com）
   *   example.com/path*  匹配域名 + 路径通配
   *   *                  匹配全部
   */
  function siteMatches(pattern, target) {
    const raw = String(pattern || '').trim().toLowerCase();
    if (!raw) return false;
    if (raw === '*') return true;

    let hostname = '';
    let pathname = '/';
    let search = '';
    if (typeof target === 'string') {
      try {
        const u = new URL(target);
        hostname = u.hostname.toLowerCase();
        pathname = u.pathname || '/';
        search = u.search || '';
      } catch (e) {
        hostname = target.toLowerCase();
      }
    } else if (target && typeof target === 'object') {
      hostname = String(target.hostname || '').toLowerCase();
      pathname = String(target.pathname || '/');
      search = String(target.search || '');
    }
    if (!hostname) return false;

    const hasPath = raw.includes('/');
    if (!hasPath && raw.startsWith('*.')) {
      const base = raw.slice(2);
      return Boolean(base) && (hostname === base || hostname.endsWith('.' + base));
    }
    if (!hasPath && !raw.includes('*')) {
      return hostname === raw || hostname.endsWith('.' + raw);
    }

    const escaped = raw.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const haystack = hasPath ? hostname + pathname + search : hostname;
    try {
      return new RegExp('^' + escaped + '$', 'i').test(haystack);
    } catch (e) {
      return false;
    }
  }

  function matchSiteList(list, target) {
    return String(list || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .some((pattern) => siteMatches(pattern, target));
  }

  function splitLines(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /** 将用户设置与默认值合并并做边界校验。 */
  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = Object.assign({}, DEFAULTS);

    for (const key of Object.keys(DEFAULTS)) {
      if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
      const fallback = DEFAULTS[key];
      const value = src[key];
      if (typeof fallback === 'number') {
        const n = Number(value);
        if (Number.isFinite(n)) out[key] = n;
      } else if (typeof fallback === 'boolean') {
        if (typeof value === 'boolean') out[key] = value;
      } else if (typeof value === 'string') {
        out[key] = value;
      }
    }

    out.provider = String(out.provider || 'deepseek').trim() || 'custom';
    out.baseUrl = normalizeBaseUrl(out.baseUrl);
    out.apiKey = String(out.apiKey || '').trim();
    out.model = String(out.model || '').trim();
    out.targetLang = LANGUAGES.some((lang) => lang.code === out.targetLang) ? out.targetLang : DEFAULTS.targetLang;
    out.sourceLang = out.sourceLang === 'auto' || LANGUAGES.some((lang) => lang.code === out.sourceLang) ? out.sourceLang : 'auto';
    out.displayMode = ['below', 'above', 'replace'].includes(out.displayMode) ? out.displayMode : DEFAULTS.displayMode;
    out.translationStyle = ['accent', 'plain'].includes(out.translationStyle) ? out.translationStyle : DEFAULTS.translationStyle;
    out.concurrency = clampInt(out.concurrency, 1, 4, DEFAULTS.concurrency);
    out.batchCharLimit = clampInt(out.batchCharLimit, 500, 6000, DEFAULTS.batchCharLimit);
    out.batchMaxItems = clampInt(out.batchMaxItems, 1, 30, DEFAULTS.batchMaxItems);
    out.maxTokens = clampInt(out.maxTokens, 256, 8192, DEFAULTS.maxTokens);
    out.temperature = clampFloat(out.temperature, 0, 2, DEFAULTS.temperature);
    out.timeoutMs = clampInt(out.timeoutMs, 10000, 300000, DEFAULTS.timeoutMs);
    out.glossary = String(out.glossary || '').slice(0, 20000);
    out.systemPrompt = String(out.systemPrompt || '').slice(0, 6000);
    out.autoTranslateSites = String(out.autoTranslateSites || '').slice(0, 4000);
    out.excludeSites = String(out.excludeSites || '').slice(0, 4000);
    return out;
  }

  /** 提供给内容脚本的设置（不含密钥 / 提示词等敏感或无用字段）。 */
  function publicSettings(settings) {
    const s = normalizeSettings(settings);
    return {
      targetLang: s.targetLang,
      displayMode: s.displayMode,
      translationStyle: s.translationStyle,
      concurrency: s.concurrency,
      batchCharLimit: s.batchCharLimit,
      batchMaxItems: s.batchMaxItems,
      selectionToolbar: s.selectionToolbar,
      inputTranslation: s.inputTranslation,
      autoTranslateSites: s.autoTranslateSites,
      excludeSites: s.excludeSites,
      model: s.model,
      timeoutMs: s.timeoutMs
    };
  }

  function toErrorMessage(error) {
    if (!error) return '未知错误';
    if (typeof error === 'string') return error;
    if (error.message) return String(error.message);
    return String(error);
  }

  function safeJsonParse(text, fallback) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return fallback;
    }
  }

  DST.utils = {
    hashString,
    hashKey,
    clamp,
    clampInt,
    clampFloat,
    debounce,
    sleep,
    escapeHtml,
    formatBytes,
    formatNumber,
    truncate,
    hasLetters,
    isBoringText,
    normalizeBaseUrl,
    chatEndpoint,
    isHttpUrl,
    siteMatches,
    matchSiteList,
    splitLines,
    normalizeSettings,
    publicSettings,
    toErrorMessage,
    safeJsonParse
  };

  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
