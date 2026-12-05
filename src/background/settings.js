/*
 * 设置读写（Service Worker 内使用）。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { STORAGE_KEYS } = DST;

  async function getSettings() {
    const data = await chrome.storage.local.get(STORAGE_KEYS.settings);
    return DST.utils.normalizeSettings(data[STORAGE_KEYS.settings] || DST.DEFAULTS);
  }

  /**
   * 合并保存设置。
   * @param {object} patch
   * @returns {Promise<object>} 规范化后的完整设置
   */
  async function saveSettings(patch) {
    const current = await getSettings();
    const next = DST.utils.normalizeSettings(Object.assign({}, current, patch || {}));
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
    return next;
  }

  async function replaceSettings(settings) {
    const next = DST.utils.normalizeSettings(settings || {});
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
    return next;
  }

  async function ensureDefaults() {
    const data = await chrome.storage.local.get(STORAGE_KEYS.settings);
    if (!data[STORAGE_KEYS.settings]) {
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: DST.DEFAULTS });
    }
  }

  DST.settings = { getSettings, saveSettings, replaceSettings, ensureDefaults };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
