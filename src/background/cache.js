/*
 * 本地译文缓存：LRU + 字符预算，持久化到 chrome.storage.local。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { STORAGE_KEYS } = DST;

  const CACHE_VERSION = 1;
  const DEFAULT_LIMIT = 1800;
  const DEFAULT_CHAR_BUDGET = 1800000;
  const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 30;

  function createTranslationCache(options) {
    const opts = options || {};
    const storage = opts.storage;
    const limit = opts.limit || DEFAULT_LIMIT;
    const charBudget = opts.charBudget || DEFAULT_CHAR_BUDGET;
    const ttlMs = opts.ttlMs || DEFAULT_TTL_MS;

    /** @type {Map<string, {v: string, a: number}>} */
    let map = new Map();
    let chars = 0;
    let loaded = false;
    let loadPromise = null;
    let dirty = false;
    let flushTimer = null;
    let flushChain = Promise.resolve();

    function countChars() {
      let total = 0;
      for (const [key, entry] of map) total += key.length + entry.v.length;
      chars = total;
    }

    async function load() {
      if (loaded) return;
      if (loadPromise) return loadPromise;
      loadPromise = (async () => {
        try {
          const data = await storage.get(STORAGE_KEYS.cache);
          const raw = data && data[STORAGE_KEYS.cache];
          if (raw && raw.version === CACHE_VERSION && Array.isArray(raw.items)) {
            for (const row of raw.items) {
              if (!Array.isArray(row) || row.length < 3) continue;
              const [key, value, at] = row;
              if (typeof key !== 'string' || typeof value !== 'string') continue;
              if (Date.now() - Number(at) > ttlMs) continue;
              map.set(key, { v: value, a: Number(at) || Date.now() });
            }
          }
        } catch (e) {
          map = new Map();
        }
        countChars();
        loaded = true;
      })();
      await loadPromise;
    }

    function evict() {
      while (map.size > 0 && (map.size > limit || chars > charBudget)) {
        const oldestKey = map.keys().next().value;
        const entry = map.get(oldestKey);
        if (!entry) break;
        map.delete(oldestKey);
        chars -= oldestKey.length + entry.v.length;
      }
    }

    async function get(key) {
      await load();
      const entry = map.get(key);
      if (!entry) return null;
      if (Date.now() - entry.a > ttlMs) {
        map.delete(key);
        chars -= key.length + entry.v.length;
        dirty = true;
        return null;
      }
      // LRU：命中后移到队尾
      map.delete(key);
      map.set(key, entry);
      return entry.v;
    }

    async function set(key, value) {
      if (typeof value !== 'string' || !value.trim()) return;
      await load();
      const existing = map.get(key);
      if (existing) {
        chars -= key.length + existing.v.length;
        map.delete(key);
      }
      map.set(key, { v: value, a: Date.now() });
      chars += key.length + value.length;
      evict();
      dirty = true;
      scheduleFlush();
    }

    function scheduleFlush() {
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flush().catch(() => {});
      }, 600);
    }

    function flush() {
      // 串行化写入：每次实际执行时再取快照，避免并发批次拿到旧快照后
      // 最后几条译文要等下一个防抖周期才落盘。
      flushChain = flushChain.then(async () => {
        if (!dirty) return;
        const snapshot = Array.from(map.entries()).map(([key, entry]) => [key, entry.v, entry.a]);
        dirty = false;
        try {
          await storage.set({
            [STORAGE_KEYS.cache]: {
              version: CACHE_VERSION,
              at: Date.now(),
              items: snapshot
            }
          });
        } catch (e) {
          dirty = true;
        }
      });
      return flushChain;
    }

    async function stats() {
      await load();
      let bytes = 0;
      for (const [key, entry] of map) bytes += key.length + entry.v.length;
      return { count: map.size, chars: bytes, maxEntries: limit, maxChars: charBudget, bytesApprox: bytes * 2 };
    }

    async function clear() {
      await load();
      await flushChain;
      map = new Map();
      chars = 0;
      dirty = false;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      await storage.set({ [STORAGE_KEYS.cache]: { version: CACHE_VERSION, at: Date.now(), items: [] } });
      return true;
    }

    return { get, set, flush, stats, clear, load };
  }

  DST.cache = { createTranslationCache, CACHE_VERSION };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
