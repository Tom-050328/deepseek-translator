/*
 * 译文渲染：把带 {{n}} 标记的模型输出还原成安全的 DOM（链接 / 加粗等）。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { parseMarkedText, stripMarkers, sanitizeModelText } = DST.markers;

  // 译文放在这些元素内部（保持列表符号、表格单元格等结构）。
  const INSIDE_TAGS = new Set([
    'P', 'LI', 'TD', 'TH', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'BLOCKQUOTE', 'FIGCAPTION', 'CAPTION', 'LEGEND', 'SUMMARY', 'LABEL', 'BUTTON'
  ]);

  // 这些元素在“仅译文”模式下也保留原文，避免破坏交互与表格布局。
  const EMBED_TAGS = new Set(['TD', 'TH', 'BUTTON', 'LABEL', 'SUMMARY']);

  const ALLOWED_INLINE = new Set([
    'A', 'B', 'STRONG', 'EM', 'I', 'U', 'S', 'DEL', 'INS',
    'CODE', 'MARK', 'SMALL', 'SUB', 'SUP', 'KBD', 'SAMP', 'VAR',
    'ABBR', 'CITE', 'Q', 'TIME'
  ]);

  function safeHref(href) {
    const raw = String(href || '').trim();
    if (!raw) return '';
    if (raw.startsWith('#')) return raw;
    try {
      const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : location.href;
      const url = new URL(raw, base);
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) return raw;
    } catch (e) {
      return '';
    }
    return '';
  }

  function createInlineElement(info) {
    const tag = String((info && info.tag) || '').toUpperCase();
    if (!ALLOWED_INLINE.has(tag)) return null;
    let element = document.createElement(tag);
    if (tag === 'A') {
      const href = safeHref(info.href);
      if (!href) return document.createElement('span');
      element.setAttribute('href', href);
      element.className = 'dst-link';
      if (info.title) element.setAttribute('title', String(info.title).slice(0, 300));
      if (info.target === '_blank' || info.target === '_self' || info.target === '_parent' || info.target === '_top') {
        element.setAttribute('target', info.target);
        if (info.target === '_blank') element.setAttribute('rel', 'noopener noreferrer');
      }
      return element;
    }
    if (tag === 'CODE') element.className = 'dst-code';
    else element.className = 'dst-inline';
    if ((tag === 'ABBR' || tag === 'TIME') && info.title) element.setAttribute('title', String(info.title).slice(0, 300));
    if (tag === 'TIME' && info.datetime) element.setAttribute('datetime', String(info.datetime).slice(0, 100));
    return element;
  }

  /**
   * 把带标记的译文构建成 DocumentFragment。
   * 标记无效时降级为纯文本，永不把模型输出当 HTML 解析。
   */
  function buildFragment(markedText, tagMap) {
    const fragment = document.createDocumentFragment();
    const text = String(markedText == null ? '' : markedText);
    const parsed = parseMarkedText(text);
    const map = tagMap || {};

    const allKnown = parsed.tagIds.every((id) => Boolean(map[id]) && ALLOWED_INLINE.has(String(map[id].tag).toUpperCase()));
    if (!parsed.valid || !allKnown) {
      const clean = sanitizeModelText(text);
      if (clean) fragment.appendChild(document.createTextNode(clean));
      return fragment;
    }

    const stack = [fragment];
    for (const token of parsed.tokens) {
      if (token.type === 'text') {
        const clean = sanitizeModelText(token.value);
        if (clean) stack[stack.length - 1].appendChild(document.createTextNode(clean));
      } else if (token.type === 'open') {
        const element = createInlineElement(map[token.id]);
        if (!element) {
          stack[stack.length - 1].appendChild(document.createTextNode(''));
          stack.push(stack[stack.length - 1]);
          continue;
        }
        stack[stack.length - 1].appendChild(element);
        stack.push(element);
      } else if (token.type === 'close') {
        if (stack.length > 1) stack.pop();
      }
    }
    return fragment;
  }

  function copyTypography(node, owner) {
    if (!owner || !owner.isConnected) return;
    let style;
    try {
      style = getComputedStyle(owner);
    } catch (e) {
      return;
    }
    const props = [
      'font-family', 'font-size', 'font-weight', 'font-style', 'line-height',
      'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'color', 'direction'
    ];
    for (const prop of props) {
      const value = style.getPropertyValue(prop);
      if (!value || value === 'normal') continue;
      // 某些渐变文字会把 color 设为透明，复制过去会让译文不可见。
      if (prop === 'color' && /rgba?\([^)]*,\s*0\s*\)$/.test(value)) continue;
      node.style.setProperty(prop, value, 'important');
    }
  }

  /**
   * 创建译文节点。
   * @param {Element} owner 原文块
   * @param {string} markedText 模型返回的带标记译文
   * @param {object} tagMap
   * @param {{style?: string, targetLang?: string}} options
   */
  function createTranslationNode(owner, markedText, tagMap, options) {
    const opts = options || {};
    const fragment = buildFragment(markedText, tagMap);
    if (!fragment.childNodes.length) return null;
    const node = document.createElement('span');
    node.className = 'dst-translation';
    node.setAttribute('data-dst-translation', '1');
    if (opts.targetLang) node.setAttribute('lang', opts.targetLang);
    node.appendChild(fragment);
    copyTypography(node, owner);

    if (opts.placement === 'embedded') {
      node.classList.add('dst-embedded');
      const tag = owner ? owner.tagName : '';
      if (tag === 'BUTTON' || tag === 'LABEL') {
        node.classList.add('dst-embedded-inline');
        if (tag === 'BUTTON') node.setAttribute('data-dst-inline', 'button');
      } else {
        node.classList.add('dst-embedded-block');
      }
    }

    if (opts.style === 'plain') node.classList.add('dst-plain');
    return node;
  }

  function plainTextOf(markedText) {
    return stripMarkers(markedText).replace(/\s+/g, ' ').trim();
  }

  DST.renderer = {
    buildFragment,
    createTranslationNode,
    copyTypography,
    plainTextOf,
    safeHref,
    INSIDE_TAGS,
    EMBED_TAGS
  };

  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
