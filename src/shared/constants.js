/*
 * 深译 · DeepSeek 沉浸式翻译
 * 共享常量。以普通脚本方式加载（内容脚本 / Service Worker / 扩展页面），
 * 同时兼容 Node（单元测试）。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});

  const VERSION = '1.0.0';
  const PROMPT_VERSION = 3;
  const PORT_NAME = 'dst-stream';

  const STORAGE_KEYS = {
    settings: 'dst.settings',
    cache: 'dst.cache',
    usage: 'dst.usage'
  };

  const DEFAULT_BASE_URL = 'https://api.deepseek.com';
  const DEFAULT_MODEL = 'deepseek-chat';

  const DEFAULTS = {
    // 接口
    provider: 'deepseek',
    baseUrl: DEFAULT_BASE_URL,
    apiKey: '',
    model: DEFAULT_MODEL,
    temperature: 0.2,
    maxTokens: 4096,
    timeoutMs: 90000,
    // 翻译
    targetLang: 'zh-CN',
    sourceLang: 'auto',
    displayMode: 'below', // below | above | replace
    translationStyle: 'accent', // accent | plain
    concurrency: 2,
    batchCharLimit: 2800,
    batchMaxItems: 12,
    glossary: '',
    systemPrompt: '',
    // 交互
    selectionToolbar: true,
    inputTranslation: true,
    autoTranslateSites: '',
    excludeSites: ''
  };

  const LANGUAGES = [
    { code: 'zh-CN', label: '简体中文', prompt: 'Simplified Chinese', common: true },
    { code: 'zh-TW', label: '繁體中文', prompt: 'Traditional Chinese', common: true },
    { code: 'en', label: '英语', prompt: 'English', common: true },
    { code: 'ja', label: '日语', prompt: 'Japanese', common: true },
    { code: 'ko', label: '韩语', prompt: 'Korean', common: true },
    { code: 'fr', label: '法语', prompt: 'French', common: true },
    { code: 'de', label: '德语', prompt: 'German', common: true },
    { code: 'es', label: '西班牙语', prompt: 'Spanish', common: true },
    { code: 'ru', label: '俄语', prompt: 'Russian', common: true },
    { code: 'pt', label: '葡萄牙语', prompt: 'Portuguese', common: true },
    { code: 'it', label: '意大利语', prompt: 'Italian', common: true },
    { code: 'ar', label: '阿拉伯语', prompt: 'Arabic', common: true },
    { code: 'th', label: '泰语', prompt: 'Thai' },
    { code: 'vi', label: '越南语', prompt: 'Vietnamese' },
    { code: 'tr', label: '土耳其语', prompt: 'Turkish' },
    { code: 'nl', label: '荷兰语', prompt: 'Dutch' },
    { code: 'pl', label: '波兰语', prompt: 'Polish' },
    { code: 'uk', label: '乌克兰语', prompt: 'Ukrainian' },
    { code: 'id', label: '印尼语', prompt: 'Indonesian' },
    { code: 'ms', label: '马来语', prompt: 'Malay' },
    { code: 'hi', label: '印地语', prompt: 'Hindi' },
    { code: 'fa', label: '波斯语', prompt: 'Persian' },
    { code: 'he', label: '希伯来语', prompt: 'Hebrew' },
    { code: 'sv', label: '瑞典语', prompt: 'Swedish' },
    { code: 'da', label: '丹麦语', prompt: 'Danish' },
    { code: 'fi', label: '芬兰语', prompt: 'Finnish' },
    { code: 'no', label: '挪威语', prompt: 'Norwegian' },
    { code: 'cs', label: '捷克语', prompt: 'Czech' },
    { code: 'ro', label: '罗马尼亚语', prompt: 'Romanian' },
    { code: 'el', label: '希腊语', prompt: 'Greek' },
    { code: 'hu', label: '匈牙利语', prompt: 'Hungarian' },
    { code: 'bg', label: '保加利亚语', prompt: 'Bulgarian' },
    { code: 'sk', label: '斯洛伐克语', prompt: 'Slovak' },
    { code: 'hr', label: '克罗地亚语', prompt: 'Croatian' },
    { code: 'sr', label: '塞尔维亚语', prompt: 'Serbian' },
    { code: 'ca', label: '加泰罗尼亚语', prompt: 'Catalan' },
    { code: 'fil', label: '菲律宾语', prompt: 'Filipino' },
    { code: 'bn', label: '孟加拉语', prompt: 'Bengali' },
    { code: 'ta', label: '泰米尔语', prompt: 'Tamil' },
    { code: 'ur', label: '乌尔都语', prompt: 'Urdu' }
  ];

  const PROVIDERS = [
    {
      id: 'deepseek',
      name: 'DeepSeek 官方',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      requiresKey: true,
      note: '官方接口，注册后在 platform.deepseek.com 创建 API Key'
    },
    {
      id: 'siliconflow',
      name: '硅基流动 SiliconFlow',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'deepseek-ai/DeepSeek-V3',
      requiresKey: true,
      note: '国内可直连的 OpenAI 兼容接口'
    },
    {
      id: 'dashscope',
      name: '阿里云百炼',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'deepseek-v3',
      requiresKey: true,
      note: '阿里云百炼的 OpenAI 兼容模式'
    },
    {
      id: 'ollama',
      name: '本地 Ollama',
      baseUrl: 'http://localhost:11434/v1',
      model: 'deepseek-r1:7b',
      requiresKey: false,
      note: '本机模型，无需 API Key；需先 ollama pull'
    },
    {
      id: 'custom',
      name: '自定义 OpenAI 兼容接口',
      baseUrl: '',
      model: '',
      requiresKey: false,
      note: '填写任何兼容 /chat/completions 的地址'
    }
  ];

  const MSG = {
    GET_PAGE_STATE: 'DST_GET_PAGE_STATE',
    TOGGLE_PAGE: 'DST_TOGGLE_PAGE',
    TRANSLATE_PAGE: 'DST_TRANSLATE_PAGE',
    RESTORE_PAGE: 'DST_RESTORE_PAGE',
    RETRY_FAILED: 'DST_RETRY_FAILED',
    TRANSLATE_BATCH: 'DST_TRANSLATE_BATCH',
    CANCEL_RUN: 'DST_CANCEL_RUN',
    TRANSLATE_TEXT: 'DST_TRANSLATE_TEXT',
    TRANSLATE_CURRENT_SELECTION: 'DST_TRANSLATE_CURRENT_SELECTION',
    PAGE_STATUS: 'DST_PAGE_STATUS',
    GET_CONTENT_SETTINGS: 'DST_GET_CONTENT_SETTINGS',
    GET_SETTINGS: 'DST_GET_SETTINGS',
    SAVE_SETTINGS: 'DST_SAVE_SETTINGS',
    TEST_CONNECTION: 'DST_TEST_CONNECTION',
    CACHE_INFO: 'DST_CACHE_INFO',
    CACHE_CLEAR: 'DST_CACHE_CLEAR',
    GET_USAGE: 'DST_GET_USAGE',
    OPEN_OPTIONS: 'DST_OPEN_OPTIONS',
    STREAM_START: 'DST_STREAM_START',
    STREAM_ABORT: 'DST_STREAM_ABORT',
    STREAM_DELTA: 'DST_STREAM_DELTA',
    STREAM_REASONING: 'DST_STREAM_REASONING',
    STREAM_DONE: 'DST_STREAM_DONE',
    STREAM_ERROR: 'DST_STREAM_ERROR'
  };

  Object.assign(DST, {
    VERSION,
    PROMPT_VERSION,
    PORT_NAME,
    STORAGE_KEYS,
    DEFAULTS,
    LANGUAGES,
    PROVIDERS,
    MSG
  });

  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
