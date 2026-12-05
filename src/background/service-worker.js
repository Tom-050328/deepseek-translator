/*
 * 深译 Service Worker：API 代理、消息路由、右键菜单、快捷键、徽标。
 * 所有 API Key 只在这里使用，内容脚本永远拿不到密钥。
 */
'use strict';

importScripts(
  '../shared/constants.js',
  '../shared/utils.js',
  '../shared/markers.js',
  '../shared/prompt.js',
  '../shared/batcher.js',
  '../shared/sse.js',
  '../background/settings.js',
  '../background/cache.js',
  '../background/api.js',
  '../background/usage.js',
  '../background/translator.js'
);

const DST = self.DST;
const { MSG, PORT_NAME, STORAGE_KEYS } = DST;

const storageAdapter = {
  get: (key) => chrome.storage.local.get(key),
  set: (value) => chrome.storage.local.set(value)
};

const cache = DST.cache.createTranslationCache({ storage: storageAdapter });
const translator = DST.translator.createTranslator({
  cache,
  getSettings: DST.settings.getSettings,
  onUsage: (usage) => DST.usage.record(usage)
});

/** runId -> AbortController；同一轮页面翻译的多个批次共享取消信号。 */
const runControllers = new Map();

function getRunController(runId) {
  const id = String(runId || 'default');
  let entry = runControllers.get(id);
  if (!entry) {
    const now = Date.now();
    for (const [key, value] of runControllers) {
      if (now - value.createdAt > 15 * 60 * 1000) runControllers.delete(key);
    }
    entry = { controller: new AbortController(), createdAt: now };
    runControllers.set(id, entry);
  }
  return entry.controller;
}

function isExtensionPage(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const url = String(sender.url || '');
  return url.startsWith('chrome-extension://' + chrome.runtime.id + '/');
}

function friendlyError(error) {
  if (!error) return '翻译失败，请稍后再试';
  if (error.name === 'AbortError') return '已取消';
  const message = String(error.message || error);
  if (error.code === 'NO_API_KEY' || error.code === 'NO_BASE_URL' || error.code === 'NO_MODEL') return message;
  if (error.code === 'TIMEOUT') return message;
  if (error.code === 'NETWORK') return message;
  return message;
}

function sendResponseLater(promise, sendResponse) {
  Promise.resolve(promise)
    .then((data) => sendResponse(Object.assign({ ok: true }, data || {})))
    .catch((error) => {
      if (error && error.name === 'AbortError') {
        sendResponse({ ok: false, error: '已取消', aborted: true });
        return;
      }
      console.warn('[深译] 处理消息失败：', error);
      sendResponse({ ok: false, error: friendlyError(error) });
    });
}

async function handleMessage(message, sender) {
  const type = message && message.type;

  if (type === MSG.GET_SETTINGS) {
    if (!isExtensionPage(sender)) throw new Error('无权限读取设置');
    const settings = await DST.settings.getSettings();
    return { settings };
  }

  if (type === MSG.SAVE_SETTINGS) {
    if (!isExtensionPage(sender)) throw new Error('无权限修改设置');
    let saved;
    if (message.settings) saved = await DST.settings.replaceSettings(message.settings);
    else saved = await DST.settings.saveSettings(message.patch || {});
    return { settings: saved };
  }

  if (type === MSG.GET_CONTENT_SETTINGS) {
    const settings = await DST.settings.getSettings();
    const local = DST.api.isLocalBase(settings.baseUrl) || settings.provider === 'ollama';
    const configured = Boolean(settings.baseUrl && settings.model && (settings.apiKey || local || settings.provider === 'custom'));
    return {
      settings: DST.utils.publicSettings(settings),
      configured,
      hasApiKey: Boolean(settings.apiKey)
    };
  }

  if (type === MSG.TRANSLATE_BATCH) {
    if (!Array.isArray(message.items) || message.items.length === 0) throw new Error('没有可翻译的段落');
    if (message.items.length > 60) throw new Error('单次请求段落过多');
    const totalChars = message.items.reduce((sum, item) => sum + String((item && item.text) || '').length, 0);
    if (totalChars > 30000) throw new Error('单次请求文本过长');
    const controller = getRunController(message.runId);
    const result = await translator.translateBatch({
      items: message.items.map((item) => ({ id: String(item.id), text: String(item.text || '') })),
      targetLang: message.targetLang,
      context: message.context,
      signal: controller.signal
    });
    return {
      translations: result.translations,
      missing: result.missing,
      cached: result.cached
    };
  }

  if (type === MSG.CANCEL_RUN) {
    const entry = runControllers.get(String(message.runId || 'default'));
    if (entry) {
      entry.controller.abort();
      runControllers.delete(String(message.runId || 'default'));
    }
    return { cancelled: true };
  }

  if (type === MSG.TEST_CONNECTION) {
    if (!isExtensionPage(sender)) throw new Error('无权限测试接口');
    const stored = await DST.settings.getSettings();
    const merged = DST.utils.normalizeSettings(Object.assign({}, stored, message.settings || {}));
    const result = await DST.api.testConnection(merged);
    return { result };
  }

  if (type === MSG.CACHE_INFO) {
    if (!isExtensionPage(sender)) throw new Error('无权限');
    return { stats: await cache.stats() };
  }

  if (type === MSG.CACHE_CLEAR) {
    if (!isExtensionPage(sender)) throw new Error('无权限');
    await cache.clear();
    return { cleared: true };
  }

  if (type === MSG.GET_USAGE) {
    if (!isExtensionPage(sender)) throw new Error('无权限');
    return { usage: await DST.usage.getUsage() };
  }

  if (type === MSG.OPEN_OPTIONS) {
    chrome.runtime.openOptionsPage();
    return { opened: true };
  }

  if (type === MSG.PAGE_STATUS) {
    if (sender.tab && sender.tab.id != null) {
      updateBadge(sender.tab.id, message);
    }
    return { ok: true };
  }

  throw new Error('未知的消息类型：' + String(type));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;
  if (!message.type.startsWith('DST_')) return false;
  handleMessage(message, sender).then(
    (data) => sendResponse(Object.assign({ ok: true }, data || {})),
    (error) => {
      if (error && error.name === 'AbortError') {
        sendResponse({ ok: false, error: '已取消', aborted: true });
        return;
      }
      sendResponse({ ok: false, error: friendlyError(error) });
    }
  );
  return true;
});

/* ------------------------------------------------------------------ */
/* 流式翻译（划词 / 输入框 / 弹窗）                                    */
/* ------------------------------------------------------------------ */

chrome.runtime.onConnect.addListener((port) => {
  if (!port || port.name !== PORT_NAME) return;

  const controller = new AbortController();
  let started = false;
  let closed = false;

  const send = (payload) => {
    if (closed) return;
    try {
      port.postMessage(payload);
    } catch (e) {
      closed = true;
    }
  };

  port.onDisconnect.addListener(() => {
    closed = true;
    controller.abort();
  });

  port.onMessage.addListener((message) => {
    if (!message || typeof message.type !== 'string') return;
    if (message.type === MSG.STREAM_ABORT) {
      controller.abort();
      return;
    }
    if (message.type !== MSG.STREAM_START || started) return;
    started = true;

    translator
      .translateText({
        text: String(message.text || ''),
        targetLang: message.targetLang,
        context: message.context,
        signal: controller.signal,
        onDelta: (delta, full) => send({ type: MSG.STREAM_DELTA, text: delta, full }),
        onReasoning: () => send({ type: MSG.STREAM_REASONING })
      })
      .then((result) => {
        send({ type: MSG.STREAM_DONE, text: result.text, cached: result.cached });
      })
      .catch((error) => {
        if (controller.signal.aborted || (error && error.name === 'AbortError')) {
          return;
        }
        send({ type: MSG.STREAM_ERROR, error: friendlyError(error) });
      });
  });
});

/* ------------------------------------------------------------------ */
/* 徽标 / 右键菜单 / 快捷键                                            */
/* ------------------------------------------------------------------ */

function updateBadge(tabId, status) {
  const phase = status && status.phase;
  let text = '';
  let color = '#4D6BFE';
  let title = '深译';
  if (phase === 'translating') {
    const done = Number(status.done) || 0;
    const total = Number(status.total) || 0;
    const percent = total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
    text = percent + '%';
    title = `正在翻译 ${done}/${total}`;
  } else if (phase === 'translated') {
    text = '译';
    title = '本页已翻译（点击扩展图标可恢复原文）';
  } else if (phase === 'error') {
    text = '!';
    color = '#D93036';
    title = '翻译出错';
  }
  try {
    chrome.action.setBadgeBackgroundColor({ tabId, color });
    chrome.action.setBadgeText({ tabId, text });
    chrome.action.setTitle({ tabId, title });
  } catch (e) {
    // 标签页可能已关闭
  }
}

function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'dst-page',
      title: '翻译 / 恢复此页（深译）',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'dst-selection',
      title: '翻译选中文本（深译）',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: 'dst-input',
      title: '翻译输入框内容（深译）',
      contexts: ['editable']
    });
    chrome.contextMenus.create({
      id: 'dst-options',
      title: '深译设置',
      contexts: ['page', 'selection', 'editable']
    });
  });
}

function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        const error = chrome.runtime.lastError;
        resolve({ ok: !error, response, error: error ? error.message : '' });
      });
    } catch (e) {
      resolve({ ok: false, error: String(e && e.message) });
    }
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || tab.id == null) return;
  if (info.menuItemId === 'dst-page') {
    sendToTab(tab.id, { type: MSG.TOGGLE_PAGE });
  } else if (info.menuItemId === 'dst-selection' || info.menuItemId === 'dst-input') {
    sendToTab(tab.id, { type: MSG.TRANSLATE_CURRENT_SELECTION });
  } else if (info.menuItemId === 'dst-options') {
    chrome.runtime.openOptionsPage();
  }
});

chrome.commands.onCommand.addListener((command) => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || tab.id == null) return;
    if (command === 'toggle-translate') {
      sendToTab(tab.id, { type: MSG.TOGGLE_PAGE });
    } else if (command === 'translate-selection') {
      sendToTab(tab.id, { type: MSG.TRANSLATE_CURRENT_SELECTION });
    }
  });
});

chrome.runtime.onInstalled.addListener((details) => {
  createContextMenus();
  DST.settings.ensureDefaults().catch(() => {});
  if (details && details.reason === 'install') {
    chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onStartup.addListener(() => {
  createContextMenus();
});

// 首次加载（开发时手动 reload）也确保菜单存在。
createContextMenus();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.settings]) {
    // 设置变化后无需额外操作：每次翻译都会读取最新设置。
  }
});
