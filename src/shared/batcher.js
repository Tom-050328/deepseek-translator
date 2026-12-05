/*
 * 分批：按字符数与条目数把段落切成适合单次请求的批次。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});

  /**
   * @param {Array<{id: string, text: string}>} items
   * @param {{maxChars?: number, maxItems?: number}} options
   * @returns {Array<Array<{id: string, text: string}>>}
   */
  function splitIntoBatches(items, options) {
    const opts = options || {};
    const maxChars = Math.max(200, Number(opts.maxChars) || 2800);
    const maxItems = Math.max(1, Number(opts.maxItems) || 12);
    const batches = [];
    let current = [];
    let currentChars = 0;

    for (const item of items || []) {
      const text = String((item && item.text) || '');
      if (!text.trim()) continue;
      const length = text.length;
      const wouldOverflow = current.length > 0 && (current.length >= maxItems || currentChars + length > maxChars);
      if (wouldOverflow) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }
      current.push({ id: String(item.id), text });
      currentChars += length + 8; // 粗略计入 JSON 键名与引号开销
      if (length >= maxChars || current.length >= maxItems) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }
    }
    if (current.length) batches.push(current);
    return batches;
  }

  DST.batcher = { splitIntoBatches };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
