/*
 * 工具栏弹窗：页面翻译开关、语言/显示模式、流式文本翻译。
 */
(function () {
  'use strict';

  const DST = window.DST;
  const { MSG, LANGUAGES, DEFAULTS, STORAGE_KEYS, PORT_NAME } = DST;
  const utils = DST.utils;

  const el = {};
  let settings = null;
  let tab = null;
  let pageState = null;
  let pageReachable = false;
  let pageAttempts = 0;
  let pollTimer = null;
  let port = null;
  let streaming = false;
  let quickResult = '';
  let toastTimer = null;

  function cacheElements() {
    const ids = [
      'configBanner', 'configBannerText', 'bannerAction', 'pageTitle', 'pageHost',
      'togglePage', 'pageProgress', 'pageStatus', 'restorePage', 'targetLang',
      'modeSwitch', 'quickInput', 'charCount', 'translateText', 'clearText',
      'copyText', 'quickOutput', 'quickError', 'footerInfo', 'openOptions',
      'openShortcuts', 'toast'
    ];
    for (const id of ids) el[id] = document.getElementById(id);
  }

  async function loadSettings() {
    const data = await chrome.storage.local.get(STORAGE_KEYS.settings);
    return utils.normalizeSettings(data[STORAGE_KEYS.settings] || DEFAULTS);
  }

  async function savePatch(patch) {
    settings = utils.normalizeSettings(Object.assign({}, settings, patch));
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: settings });
    renderConfig();
  }

  function isConfigured() {
    if (!settings || !settings.baseUrl || !settings.model) return false;
    if (settings.apiKey) return true;
    if (settings.provider === 'ollama' || settings.provider === 'custom') return true;
    return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(settings.baseUrl);
  }

  function hostOf(url) {
    try {
      const parsed = new URL(url);
      return parsed.hostname + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '');
    } catch (e) {
      return '';
    }
  }

  function isTranslatableUrl(url) {
    return /^https?:\/\//i.test(String(url || ''));
  }

  function toast(message, type) {
    if (!el.toast) return;
    el.toast.textContent = String(message || '');
    el.toast.dataset.type = type || 'info';
    el.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, type === 'error' ? 4200 : 2400);
  }

  function renderConfig() {
    const configured = isConfigured();
    el.configBanner.hidden = configured;
    if (!configured) {
      el.configBannerText.textContent = settings.apiKey
        ? '请补全接口地址与模型名称'
        : '尚未配置 DeepSeek API Key，配置后即可开始翻译';
      el.footerInfo.textContent = '未配置 API';
    } else {
      const provider = settings.provider === 'custom' || settings.provider === 'ollama' ? '自定义接口' : 'DeepSeek';
      el.footerInfo.textContent = `${provider} · ${settings.model}`;
    }
  }

  function populateLanguages() {
    const select = el.targetLang;
    select.innerHTML = '';
    const common = document.createElement('optgroup');
    common.label = '常用';
    const more = document.createElement('optgroup');
    more.label = '更多语言';
    for (const lang of LANGUAGES) {
      const option = document.createElement('option');
      option.value = lang.code;
      option.textContent = lang.label;
      (lang.common ? common : more).appendChild(option);
    }
    select.appendChild(common);
    select.appendChild(more);
    select.value = settings.targetLang;
  }

  function renderMode() {
    for (const button of el.modeSwitch.querySelectorAll('button[data-mode]')) {
      button.classList.toggle('active', button.dataset.mode === settings.displayMode);
      button.setAttribute('aria-pressed', button.dataset.mode === settings.displayMode ? 'true' : 'false');
    }
  }

  function setTranslatingButton(translating) {
    el.togglePage.classList.toggle('is-stop', Boolean(translating));
  }

  function renderPageState() {
    if (!tab || !isTranslatableUrl(tab.url)) {
      el.togglePage.disabled = true;
      el.togglePage.textContent = '无法翻译';
      el.pageStatus.textContent = '浏览器内置页面不支持翻译';
      el.pageStatus.dataset.tone = 'error';
      el.pageProgress.hidden = true;
      el.restorePage.hidden = true;
      return;
    }

    const phase = pageState && pageState.phase ? pageState.phase : 'idle';
    const done = (pageState && pageState.done) || 0;
    const total = (pageState && pageState.total) || 0;
    const translated = (pageState && pageState.translated) || 0;

    if (!pageReachable && !pageState) {
      el.togglePage.disabled = false;
      el.togglePage.textContent = '翻译此页';
      setTranslatingButton(false);
      el.pageStatus.textContent =
        pageAttempts > 2 ? '页面尚未就绪，如无法翻译请刷新页面' : '正在连接页面…';
      el.pageStatus.dataset.tone = pageAttempts > 2 ? 'error' : '';
      el.pageProgress.hidden = true;
      el.restorePage.hidden = true;
      return;
    }

    el.togglePage.disabled = false;
    if (phase === 'translating') {
      const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      el.togglePage.textContent = '停止翻译';
      setTranslatingButton(true);
      el.pageProgress.hidden = false;
      el.pageProgress.querySelector('i').style.width = percent + '%';
      el.pageStatus.textContent = `翻译中 ${done}/${total}…`;
      el.pageStatus.dataset.tone = '';
      el.restorePage.hidden = true;
      return;
    }

    setTranslatingButton(false);
    el.pageProgress.hidden = true;

    if (phase === 'translated') {
      el.togglePage.textContent = '恢复原文';
      el.pageStatus.textContent = `已翻译 ${translated || total} 段`;
      el.pageStatus.dataset.tone = 'ok';
      el.restorePage.hidden = true;
      return;
    }

    if (phase === 'error') {
      el.togglePage.textContent = (pageState && pageState.failed > 0) ? '重试' : '重新翻译';
      el.pageStatus.textContent = (pageState && pageState.error) || `有 ${(pageState && pageState.failed) || 0} 段未翻译`;
      el.pageStatus.dataset.tone = 'error';
      el.restorePage.hidden = translated === 0;
      return;
    }

    el.togglePage.textContent = '翻译此页';
    el.pageStatus.textContent = '尚未翻译';
    el.pageStatus.dataset.tone = '';
    el.restorePage.hidden = true;
  }

  async function loadTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    tab = tabs && tabs[0];
    if (!tab) return;
    el.pageTitle.textContent = tab.title || '当前页面';
    el.pageHost.textContent = hostOf(tab.url || tab.pendingUrl) || '';
    el.pageTitle.title = tab.title || '';
    renderPageState();
  }

  async function refreshPageState() {
    if (!tab || !tab.id || !isTranslatableUrl(tab.url)) {
      renderPageState();
      return;
    }
    try {
      const state = await chrome.tabs.sendMessage(tab.id, { type: MSG.GET_PAGE_STATE });
      if (state && typeof state === 'object') {
        pageState = state;
        pageReachable = true;
        pageAttempts = 0;
      }
    } catch (e) {
      pageReachable = false;
      pageAttempts += 1;
      pageState = null;
    }
    renderPageState();
  }

  async function sendToTab(type) {
    if (!tab || !tab.id) return;
    el.togglePage.disabled = true;
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type });
      if (response && response.ok === false && response.error) {
        toast(response.error, 'error');
      }
    } catch (e) {
      toast('无法连接页面，请刷新页面后重试', 'error');
      pageReachable = false;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    el.togglePage.disabled = false;
    await refreshPageState();
  }

  async function onTogglePage() {
    if (!tab || !isTranslatableUrl(tab.url)) {
      toast('当前页面不支持翻译', 'error');
      return;
    }
    if (!isConfigured()) {
      toast('请先配置 DeepSeek API Key', 'error');
      chrome.runtime.openOptionsPage();
      return;
    }
    const phase = (pageState && pageState.phase) || 'idle';
    let type = MSG.TRANSLATE_PAGE;
    if (phase === 'translating' || phase === 'translated') type = MSG.RESTORE_PAGE;
    else if (phase === 'error' && pageState.failed > 0) type = MSG.RETRY_FAILED;
    await sendToTab(type);
  }

  function updateCharCount() {
    const length = el.quickInput.value.length;
    el.charCount.textContent = `${length} / 8000`;
  }

  function resetQuick(buttonText) {
    streaming = false;
    el.translateText.textContent = buttonText || '翻译';
    el.translateText.classList.remove('is-stop');
    el.quickOutput.classList.remove('streaming');
    el.copyText.hidden = !quickResult;
  }

  function abortQuick(silent) {
    if (!streaming) return;
    if (port) {
      try {
        port.postMessage({ type: MSG.STREAM_ABORT });
        port.disconnect();
      } catch (e) {
        // ignore
      }
      port = null;
    }
    resetQuick('翻译');
    el.quickOutput.classList.remove('streaming');
    const partial = el.quickOutput.textContent.trim();
    if (partial && partial !== '正在翻译…' && partial !== 'DeepSeek 正在思考…') {
      quickResult = partial;
      el.copyText.hidden = false;
    }
    if (!silent) toast('已停止翻译', 'info');
  }

  async function startQuick() {
    const text = el.quickInput.value.trim();
    if (!text) {
      toast('请输入要翻译的文本', 'info');
      el.quickInput.focus();
      return;
    }
    if (!isConfigured()) {
      toast('请先配置 DeepSeek API Key', 'error');
      chrome.runtime.openOptionsPage();
      return;
    }

    quickResult = '';
    el.quickError.hidden = true;
    el.quickOutput.hidden = false;
    el.quickOutput.textContent = '正在翻译…';
    el.quickOutput.classList.add('streaming');
    el.copyText.hidden = true;
    streaming = true;
    el.translateText.textContent = '停止';
    el.translateText.classList.add('is-stop');

    let current = null;
    try {
      current = chrome.runtime.connect({ name: PORT_NAME });
    } catch (e) {
      streaming = false;
      resetQuick();
      el.quickError.hidden = false;
      el.quickError.textContent = '无法连接扩展后台，请重新打开弹窗。';
      return;
    }
    port = current;
    let settled = false;

    current.onMessage.addListener((message) => {
      if (!message || !message.type) return;
      if (message.type === MSG.STREAM_DELTA) {
        el.quickOutput.textContent = message.full || message.text;
        el.quickOutput.classList.add('streaming');
      } else if (message.type === MSG.STREAM_REASONING) {
        el.quickOutput.textContent = 'DeepSeek 正在思考…';
      } else if (message.type === MSG.STREAM_DONE) {
        settled = true;
        quickResult = message.text || '';
        el.quickOutput.textContent = quickResult;
        el.quickOutput.classList.remove('streaming');
        el.quickError.hidden = true;
        port = null;
        resetQuick();
        try {
          current.disconnect();
        } catch (e) {
          // ignore
        }
      } else if (message.type === MSG.STREAM_ERROR) {
        settled = true;
        streaming = false;
        port = null;
        el.quickOutput.hidden = true;
        el.quickError.hidden = false;
        el.quickError.textContent = message.error || '翻译失败，请稍后再试';
        resetQuick();
        try {
          current.disconnect();
        } catch (e) {
          // ignore
        }
      }
    });

    current.onDisconnect.addListener(() => {
      if (!settled && streaming) {
        streaming = false;
        port = null;
        el.quickOutput.classList.remove('streaming');
        el.quickOutput.hidden = true;
        el.quickError.hidden = false;
        el.quickError.textContent = '与扩展后台的连接已中断，请重试。';
        resetQuick();
      }
    });

    try {
      current.postMessage({
        type: MSG.STREAM_START,
        text,
        targetLang: settings.targetLang,
        context: utils.truncate(`${tab && tab.title ? tab.title : ''} | ${tab ? hostOf(tab.url) : ''}`, 200)
      });
    } catch (e) {
      streaming = false;
      port = null;
      resetQuick();
      el.quickError.hidden = false;
      el.quickError.textContent = '无法连接扩展后台，请重新打开弹窗。';
    }
  }

  async function copyQuick() {
    if (!quickResult) return;
    try {
      await navigator.clipboard.writeText(quickResult);
      toast('已复制译文', 'success');
      return;
    } catch (e) {
      // fallback
    }
    try {
      const area = document.createElement('textarea');
      area.value = quickResult;
      area.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      toast(ok ? '已复制译文' : '复制失败，请手动选择', ok ? 'success' : 'error');
    } catch (e) {
      toast('复制失败，请手动选择', 'error');
    }
  }

  function bindEvents() {
    el.togglePage.addEventListener('click', onTogglePage);
    el.restorePage.addEventListener('click', () => sendToTab(MSG.RESTORE_PAGE));
    el.openOptions.addEventListener('click', () => chrome.runtime.openOptionsPage());
    el.bannerAction.addEventListener('click', () => chrome.runtime.openOptionsPage());
    el.openShortcuts.addEventListener('click', () => {
      chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    });

    el.targetLang.addEventListener('change', async () => {
      await savePatch({ targetLang: el.targetLang.value });
      renderMode();
      if (pageState && pageState.phase === 'translated') {
        toast('目标语言已保存，重新翻译后生效', 'info');
      }
    });

    el.modeSwitch.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-mode]');
      if (!button) return;
      await savePatch({ displayMode: button.dataset.mode });
      renderMode();
      if (pageState && (pageState.phase === 'translated' || pageState.phase === 'error')) {
        toast('显示方式已保存，重新翻译后生效', 'info');
      }
    });

    el.quickInput.addEventListener('input', updateCharCount);
    el.quickInput.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (streaming) abortQuick(true);
        startQuick();
      }
    });
    el.translateText.addEventListener('click', () => {
      if (streaming) {
        abortQuick(false);
        return;
      }
      startQuick();
    });
    el.clearText.addEventListener('click', () => {
      el.quickInput.value = '';
      el.quickOutput.hidden = true;
      el.quickOutput.textContent = '';
      el.quickError.hidden = true;
      el.copyText.hidden = true;
      quickResult = '';
      updateCharCount();
      el.quickInput.focus();
    });
    el.copyText.addEventListener('click', copyQuick);
  }

  async function init() {
    cacheElements();
    settings = await loadSettings();
    populateLanguages();
    renderMode();
    renderConfig();
    updateCharCount();
    bindEvents();
    await loadTab();
    await refreshPageState();
    pollTimer = setInterval(refreshPageState, 700);
    window.addEventListener('unload', () => {
      if (pollTimer) clearInterval(pollTimer);
      abortQuick(true);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
