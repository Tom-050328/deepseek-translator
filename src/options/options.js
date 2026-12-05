/*
 * 设置页：API 配置、翻译偏好、术语表、站点规则、缓存与导入导出。
 */
(function () {
  'use strict';

  const DST = window.DST;
  const { MSG, DEFAULTS, LANGUAGES, PROVIDERS, STORAGE_KEYS, VERSION } = DST;
  const utils = DST.utils;

  const el = {};
  let settings = null;
  let saveTimer = null;
  let toastTimer = null;

  function cacheElements() {
    const ids = [
      'saveStatus', 'shortcutsBtn', 'shortcutsBtn2', 'provider', 'providerNote',
      'baseUrl', 'model', 'apiKey', 'toggleKey', 'temperature', 'temperatureValue',
      'maxTokens', 'timeout', 'testConnection', 'testResult', 'targetLang',
      'translationStyle', 'concurrency', 'concurrencyValue', 'batchCharLimit',
      'batchCharValue', 'batchMaxItems', 'batchMaxValue', 'glossary', 'systemPrompt',
      'selectionToolbar', 'inputTranslation', 'autoTranslateSites', 'excludeSites',
      'cacheInfo', 'clearCache', 'usageInfo', 'includeKey', 'exportSettings',
      'importSettings', 'importFile', 'resetSettings', 'toast'
    ];
    for (const id of ids) el[id] = document.getElementById(id);
  }

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const error = chrome.runtime.lastError;
          resolve(error ? { ok: false, error: error.message } : response);
        });
      } catch (e) {
        resolve({ ok: false, error: String((e && e.message) || e) });
      }
    });
  }

  function toast(message, type) {
    el.toast.textContent = String(message || '');
    el.toast.dataset.type = type || 'info';
    el.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, type === 'error' ? 4600 : 2600);
  }

  function setSaveStatus(state) {
    const labels = { saved: '已保存', saving: '保存中…', error: '保存失败' };
    el.saveStatus.dataset.state = state;
    el.saveStatus.textContent = labels[state] || '已保存';
  }

  function buildOptions() {
    for (const provider of PROVIDERS) {
      const option = document.createElement('option');
      option.value = provider.id;
      option.textContent = provider.name;
      el.provider.appendChild(option);
    }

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
    el.targetLang.appendChild(common);
    el.targetLang.appendChild(more);
  }

  function updateOutputs() {
    el.temperatureValue.textContent = Number(el.temperature.value || 0).toFixed(2);
    el.concurrencyValue.textContent = String(Number(el.concurrency.value) || 2);
    el.batchCharValue.textContent = utils.formatNumber(Number(el.batchCharLimit.value) || 2800);
    el.batchMaxValue.textContent = String(Number(el.batchMaxItems.value) || 12);
  }

  function updateProviderNote() {
    const provider = PROVIDERS.find((item) => item.id === el.provider.value);
    el.providerNote.textContent = provider ? provider.note : '';
  }

  function applySettings(value) {
    const s = utils.normalizeSettings(value);
    settings = s;
    el.provider.value = s.provider;
    el.baseUrl.value = s.baseUrl || '';
    el.model.value = s.model || '';
    el.apiKey.value = s.apiKey || '';
    el.temperature.value = String(s.temperature);
    el.maxTokens.value = String(s.maxTokens);
    el.timeout.value = String(Math.round(s.timeoutMs / 1000));
    el.targetLang.value = s.targetLang;
    const mode = document.querySelector(`input[name="displayMode"][value="${s.displayMode}"]`);
    if (mode) mode.checked = true;
    el.translationStyle.value = s.translationStyle;
    el.concurrency.value = String(s.concurrency);
    el.batchCharLimit.value = String(s.batchCharLimit);
    el.batchMaxItems.value = String(s.batchMaxItems);
    el.glossary.value = s.glossary || '';
    el.systemPrompt.value = s.systemPrompt || '';
    el.selectionToolbar.checked = Boolean(s.selectionToolbar);
    el.inputTranslation.checked = Boolean(s.inputTranslation);
    el.autoTranslateSites.value = s.autoTranslateSites || '';
    el.excludeSites.value = s.excludeSites || '';
    updateOutputs();
    updateProviderNote();
  }

  function collectSettings() {
    const checkedMode = document.querySelector('input[name="displayMode"]:checked');
    return utils.normalizeSettings({
      provider: el.provider.value,
      baseUrl: el.baseUrl.value,
      model: el.model.value,
      apiKey: el.apiKey.value,
      temperature: Number(el.temperature.value),
      maxTokens: Number(el.maxTokens.value),
      timeoutMs: Number(el.timeout.value) * 1000,
      targetLang: el.targetLang.value,
      displayMode: checkedMode ? checkedMode.value : DEFAULTS.displayMode,
      translationStyle: el.translationStyle.value,
      concurrency: Number(el.concurrency.value),
      batchCharLimit: Number(el.batchCharLimit.value),
      batchMaxItems: Number(el.batchMaxItems.value),
      glossary: el.glossary.value,
      systemPrompt: el.systemPrompt.value,
      selectionToolbar: el.selectionToolbar.checked,
      inputTranslation: el.inputTranslation.checked,
      autoTranslateSites: el.autoTranslateSites.value,
      excludeSites: el.excludeSites.value
    });
  }

  async function persist() {
    try {
      settings = collectSettings();
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: settings });
      setSaveStatus('saved');
      updateProviderNote();
    } catch (error) {
      setSaveStatus('error');
      toast('保存失败：' + utils.toErrorMessage(error), 'error');
    }
  }

  function scheduleSave() {
    setSaveStatus('saving');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persist();
    }, 450);
  }

  function applyProviderPreset() {
    const provider = PROVIDERS.find((item) => item.id === el.provider.value);
    if (!provider) return;
    if (provider.baseUrl) {
      el.baseUrl.value = provider.baseUrl;
      el.model.value = provider.model;
    }
    updateProviderNote();
    scheduleSave();
  }

  function showTestResult(message, tone) {
    el.testResult.hidden = false;
    el.testResult.dataset.tone = tone || '';
    el.testResult.textContent = message;
  }

  async function testConnection() {
    const current = collectSettings();
    if (!current.baseUrl) {
      showTestResult('请先填写 Base URL。', 'error');
      return;
    }
    if (!current.model) {
      showTestResult('请先填写模型名称。', 'error');
      return;
    }
    el.testConnection.disabled = true;
    el.testConnection.textContent = '测试中…';
    showTestResult('正在连接 ' + current.baseUrl + ' …', '');
    try {
      const response = await send({ type: MSG.TEST_CONNECTION, settings: current });
      if (!response || !response.ok) throw new Error((response && response.error) || '测试失败');
      const result = response.result || {};
      showTestResult(
        `连接成功 · ${result.latencyMs} ms · 模型 ${result.model || current.model}` +
          (result.sample ? ` · 回复：${result.sample}` : ''),
        'ok'
      );
    } catch (error) {
      showTestResult('连接失败：' + utils.toErrorMessage(error), 'error');
    } finally {
      el.testConnection.disabled = false;
      el.testConnection.textContent = '测试连接';
    }
  }

  async function loadCacheInfo() {
    const response = await send({ type: MSG.CACHE_INFO });
    if (response && response.ok && response.stats) {
      const stats = response.stats;
      el.cacheInfo.textContent = stats.count
        ? `${utils.formatNumber(stats.count)} 条 · 约 ${utils.formatBytes(stats.bytesApprox)}`
        : '暂无缓存';
    } else {
      el.cacheInfo.textContent = '统计不可用';
    }
  }

  async function loadUsage() {
    const response = await send({ type: MSG.GET_USAGE });
    if (response && response.ok && response.usage) {
      const usage = response.usage;
      const total = Number(usage.totalTokens) || 0;
      if (!total) {
        el.usageInfo.textContent = '暂无用量记录';
      } else {
        el.usageInfo.textContent = `${utils.formatNumber(usage.requests)} 次请求 · 输入 ${utils.formatNumber(
          usage.promptTokens
        )} · 输出 ${utils.formatNumber(usage.completionTokens)} tokens`;
      }
    } else {
      el.usageInfo.textContent = '统计不可用';
    }
  }

  async function clearCache() {
    if (!window.confirm('确定清空所有本地译文缓存吗？此操作不会影响 API Key。')) return;
    const response = await send({ type: MSG.CACHE_CLEAR });
    if (response && response.ok) {
      toast('缓存已清空', 'success');
      loadCacheInfo();
    } else {
      toast((response && response.error) || '清空失败', 'error');
    }
  }

  function exportSettings() {
    const current = collectSettings();
    const includeKey = el.includeKey.checked;
    if (!includeKey) current.apiKey = '';
    const payload = {
      app: 'deepseek-translator',
      version: VERSION,
      exportedAt: new Date().toISOString(),
      settings: current
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `deepseek-translator-settings-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(includeKey ? '设置已导出（包含 API Key，请妥善保管）' : '设置已导出（不含 API Key）', 'success');
  }

  async function importSettingsFromFile(file) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const raw = data && data.settings ? data.settings : data;
      if (!raw || typeof raw !== 'object') throw new Error('文件中没有有效的设置');
      const imported = utils.normalizeSettings(raw);
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      settings = imported;
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: imported });
      applySettings(imported);
      setSaveStatus('saved');
      toast('设置已导入', 'success');
    } catch (error) {
      toast('导入失败：' + utils.toErrorMessage(error), 'error');
    } finally {
      el.importFile.value = '';
    }
  }

  async function resetSettings() {
    if (!window.confirm('恢复默认设置将清空 API Key 与所有翻译偏好（本地缓存会保留），确定继续吗？')) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const defaults = utils.normalizeSettings(DEFAULTS);
    settings = defaults;
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: defaults });
    applySettings(defaults);
    setSaveStatus('saved');
    toast('已恢复默认设置', 'success');
    loadCacheInfo();
  }

  function toggleKeyVisibility() {
    const visible = el.apiKey.type === 'text';
    el.apiKey.type = visible ? 'password' : 'text';
    el.toggleKey.textContent = visible ? '显示' : '隐藏';
  }

  function openShortcuts() {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  }

  function bindEvents() {
    el.provider.addEventListener('change', applyProviderPreset);
    el.testConnection.addEventListener('click', testConnection);
    el.toggleKey.addEventListener('click', toggleKeyVisibility);
    el.clearCache.addEventListener('click', clearCache);
    el.exportSettings.addEventListener('click', exportSettings);
    el.importSettings.addEventListener('click', () => el.importFile.click());
    el.importFile.addEventListener('change', () => {
      const file = el.importFile.files && el.importFile.files[0];
      if (file) importSettingsFromFile(file);
    });
    el.resetSettings.addEventListener('click', resetSettings);
    el.shortcutsBtn.addEventListener('click', openShortcuts);
    el.shortcutsBtn2.addEventListener('click', openShortcuts);

    const form = document.querySelector('main');
    form.addEventListener('input', (event) => {
      const target = event.target;
      if (!target || !target.id) return;
      if (['temperature', 'concurrency', 'batchCharLimit', 'batchMaxItems'].includes(target.id)) {
        updateOutputs();
      }
      if (target.type === 'file') return;
      scheduleSave();
    });
    form.addEventListener('change', (event) => {
      const target = event.target;
      if (!target || target.type === 'file') return;
      scheduleSave();
    });

    window.addEventListener('beforeunload', () => {
      if (!saveTimer) return;
      clearTimeout(saveTimer);
      saveTimer = null;
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.settings]: collectSettings() });
      } catch (e) {
        // ignore
      }
    });
  }

  async function loadSettings() {
    const data = await chrome.storage.local.get(STORAGE_KEYS.settings);
    return utils.normalizeSettings(data[STORAGE_KEYS.settings] || DEFAULTS);
  }

  async function init() {
    cacheElements();
    buildOptions();
    settings = await loadSettings();
    applySettings(settings);
    bindEvents();
    setSaveStatus('saved');
    await Promise.all([loadCacheInfo(), loadUsage()]);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
