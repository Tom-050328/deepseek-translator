/*
 * 行内标记（inline marker）解析与还原。
 *
 * 为了在翻译结果中保留原文的链接、加粗等行内格式，提取段落时把行内元素
 * 变成 {{0}}…{{/0}} 标记；模型只需原样保留标记，渲染时用原文元素克隆重建。
 * 模型输出永远不会被当作 HTML 解析，避免 XSS。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});

  const MARKER_RE = /\{\{\s*(\/?)\s*(\d+)\s*\}\}/g;

  /**
   * 把带标记的字符串解析成 token 序列。
   * @returns {{tokens: Array, valid: boolean, tagIds: string[]}}
   */
  function parseMarkedText(text) {
    const input = String(text == null ? '' : text);
    const tokens = [];
    const tagIds = [];
    const stack = [];
    let valid = true;
    let lastIndex = 0;
    MARKER_RE.lastIndex = 0;

    let match;
    while ((match = MARKER_RE.exec(input))) {
      if (match.index > lastIndex) {
        tokens.push({ type: 'text', value: input.slice(lastIndex, match.index) });
      }
      const closing = Boolean(match[1]);
      const id = match[2];
      if (!closing) {
        stack.push(id);
        tagIds.push(id);
        tokens.push({ type: 'open', id });
      } else if (stack.length && stack[stack.length - 1] === id) {
        stack.pop();
        tokens.push({ type: 'close', id });
      } else {
        // 标记错位：整体降级为纯文本，保证可读性。
        valid = false;
        tokens.push({ type: 'text', value: match[0] });
      }
      lastIndex = MARKER_RE.lastIndex;
    }
    if (lastIndex < input.length) {
      tokens.push({ type: 'text', value: input.slice(lastIndex) });
    }
    if (stack.length) valid = false;

    return { tokens, valid, tagIds };
  }

  /** 去掉所有标记（含模型留下但未闭合的标记）。 */
  function stripMarkers(text) {
    return String(text == null ? '' : text).replace(MARKER_RE, '');
  }

  /** 解码模型偶尔输出的 HTML 实体（渲染方式始终是 textContent）。 */
  function decodeEntities(text) {
    const map = {
      '&amp;': '&',
      '&lt;': '<',
      '&gt;': '>',
      '&quot;': '"',
      '&#39;': "'",
      '&#x27;': "'",
      '&nbsp;': '\u00a0'
    };
    return String(text).replace(/&(?:amp|lt|gt|quot|#39|#x27|nbsp);/gi, (entity) => map[entity.toLowerCase()] || entity);
  }

  /**
   * 清理模型输出中的杂讯：markdown 代码围栏、意外 HTML 标签、残留标记、实体。
   * 注意：最终一律以 textContent 渲染，这里只是让文字更干净。
   */
  function sanitizeModelText(text) {
    let out = String(text == null ? '' : text);
    out = out.replace(/^```(?:json|markdown|md|text)?\s*/i, '').replace(/\s*```\s*$/i, '');
    out = out.replace(/<\/?(?:b|i|em|strong|a|span|p|div|br|code|pre|u|s|mark|small|sub|sup|ul|ol|li|h[1-6])\b[^>]*>/gi, '');
    out = stripMarkers(out);
    out = decodeEntities(out);
    out = out.replace(/\r\n?/g, '\n');
    return out;
  }

  DST.markers = {
    MARKER_RE,
    parseMarkedText,
    stripMarkers,
    decodeEntities,
    sanitizeModelText
  };

  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
