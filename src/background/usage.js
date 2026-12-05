/*
 * 累计 API 用量统计（本地保存）。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { STORAGE_KEYS } = DST;

  const EMPTY = { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, since: 0 };
  let pending = null;
  let flushTimer = null;
  let flushing = Promise.resolve();

  async function read() {
    const data = await chrome.storage.local.get(STORAGE_KEYS.usage);
    const stored = data[STORAGE_KEYS.usage] || {};
    return {
      requests: Number(stored.requests) || 0,
      promptTokens: Number(stored.promptTokens) || 0,
      completionTokens: Number(stored.completionTokens) || 0,
      totalTokens: Number(stored.totalTokens) || 0,
      since: Number(stored.since) || 0
    };
  }

  async function write(value) {
    await chrome.storage.local.set({ [STORAGE_KEYS.usage]: value });
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flush().catch(() => {});
    }, 800);
  }

  async function flush() {
    if (!pending) return flushing;
    const delta = pending;
    pending = null;
    flushing = flushing.then(async () => {
      const current = await read();
      const next = {
        requests: current.requests + delta.requests,
        promptTokens: current.promptTokens + delta.promptTokens,
        completionTokens: current.completionTokens + delta.completionTokens,
        totalTokens: current.totalTokens + delta.totalTokens,
        since: current.since || Date.now()
      };
      await write(next);
    });
    return flushing;
  }

  async function record(usage) {
    if (!usage) return;
    const requests = 1;
    const promptTokens = Number(usage.prompt_tokens) || 0;
    const completionTokens = Number(usage.completion_tokens) || 0;
    const totalTokens = Number(usage.total_tokens) || promptTokens + completionTokens;
    if (pending) {
      pending.requests += requests;
      pending.promptTokens += promptTokens;
      pending.completionTokens += completionTokens;
      pending.totalTokens += totalTokens;
    } else {
      pending = { requests, promptTokens, completionTokens, totalTokens };
    }
    scheduleFlush();
  }

  async function getUsage() {
    const stored = await read();
    if (!pending) return stored;
    return {
      requests: stored.requests + pending.requests,
      promptTokens: stored.promptTokens + pending.promptTokens,
      completionTokens: stored.completionTokens + pending.completionTokens,
      totalTokens: stored.totalTokens + pending.totalTokens,
      since: stored.since || Date.now()
    };
  }

  async function resetUsage() {
    pending = null;
    await write(Object.assign({}, EMPTY, { since: Date.now() }));
    return getUsage();
  }

  DST.usage = { record, getUsage, resetUsage, flush };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
