/*
 * 段落提取器：把页面切分成可翻译的块，并把行内格式转换成 {{n}} 标记。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});
  const { hasLetters, isBoringText } = DST.utils;
  const { stripMarkers } = DST.markers;

  const MAX_TEXT_LENGTH = 8000;

  // 可能成为译文容器的块级标签（按“最接近文本的块级祖先”归属）。
  const CANDIDATE_TAGS = new Set([
    'P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'TD', 'TH', 'DT', 'DD', 'BLOCKQUOTE', 'FIGCAPTION', 'CAPTION',
    'SUMMARY', 'ARTICLE', 'SECTION', 'ASIDE', 'HEADER', 'FOOTER',
    'NAV', 'MAIN', 'FIGURE', 'DETAILS', 'DIALOG', 'ADDRESS',
    'FIELDSET', 'LEGEND', 'CENTER', 'FORM', 'BUTTON'
  ]);

  const CANDIDATE_SELECTOR = Array.from(CANDIDATE_TAGS).map((tag) => tag.toLowerCase()).join(',');

  // 这些元素整体不翻译（代码块、表单控件、媒体、编辑器等）。
  const SKIP_SELECTOR = [
    'script', 'style', 'noscript', 'template', 'svg', 'math', 'canvas',
    'video', 'audio', 'iframe', 'object', 'embed',
    'textarea', 'input', 'select', 'option', 'optgroup',
    'pre', 'rt', 'rp',
    '[contenteditable]:not([contenteditable="false"])',
    '[translate="no"]', '.notranslate', '#dst-ui-host',
    '.dst-translation', '[data-dst-ignore]'
  ].join(',');

  // 行内格式标记：翻译后按原结构重建。
  const INLINE_MARK_TAGS = new Set([
    'A', 'B', 'STRONG', 'EM', 'I', 'U', 'S', 'DEL', 'INS',
    'CODE', 'MARK', 'SMALL', 'SUB', 'SUP', 'KBD', 'SAMP', 'VAR',
    'ABBR', 'CITE', 'Q', 'TIME'
  ]);

  function isSkipped(element) {
    if (!element || element.nodeType !== 1) return false;
    if (element.id === 'dst-ui-host') return true;
    return Boolean(element.closest(SKIP_SELECTOR));
  }

  function isVisible(element, cache) {
    if (cache.has(element)) return cache.get(element);
    let visible = true;
    try {
      if (!element.isConnected) visible = false;
      else {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') visible = false;
        else if (Number(style.opacity) === 0) visible = false;
        else if (element.getClientRects().length === 0) visible = false;
      }
    } catch (e) {
      visible = false;
    }
    cache.set(element, visible);
    return visible;
  }

  function describeTag(element) {
    const tag = element.tagName;
    const info = { tag };
    if (tag === 'A') {
      const href = element.getAttribute('href');
      if (href) info.href = href;
      const title = element.getAttribute('title');
      if (title) info.title = title;
      if (element.getAttribute('target')) info.target = element.getAttribute('target');
    } else if (tag === 'ABBR' || tag === 'TIME') {
      const title = element.getAttribute('title');
      if (title) info.title = title;
      const datetime = element.getAttribute('datetime');
      if (datetime) info.datetime = datetime;
    }
    return info;
  }

  function subtreeHasText(element, ownTextNodes) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      if (ownTextNodes.has(node)) return true;
    }
    return false;
  }

  /**
   * 构建带标记的文本。只包含属于该块的文本节点，嵌套块由各自处理。
   */
  function buildMarkedText(owner, ownTextNodes) {
    const tagMap = {};
    let nextId = 0;
    let output = '';

    function walk(parent) {
      const children = parent.childNodes;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.nodeType === Node.TEXT_NODE) {
          if (!ownTextNodes.has(child)) continue;
          output += String(child.nodeValue || '').replace(/\s+/g, ' ');
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        if (child.tagName === 'BR') {
          output += '\n';
          continue;
        }
        if (CANDIDATE_TAGS.has(child.tagName) || isSkipped(child)) continue;
        if (!subtreeHasText(child, ownTextNodes)) continue;

        if (INLINE_MARK_TAGS.has(child.tagName)) {
          const id = String(nextId++);
          tagMap[id] = describeTag(child);
          output += '{{' + id + '}}';
          walk(child);
          output += '{{/' + id + '}}';
        } else {
          walk(child);
        }
      }
    }

    walk(owner);
    output = output
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .trim();

    return { markedText: output, tagMap };
  }

  /**
   * 收集页面中的翻译单元。
   * @param {Element} [root]
   * @param {{maxTextLength?: number}} [options]
   * @returns {{units: Array, stats: {tooLong: number, candidates: number}}}
   */
  function collect(root, options) {
    const opts = options || {};
    const limit = opts.maxTextLength || MAX_TEXT_LENGTH;
    const start = root || document.body;
    const units = [];
    const stats = { tooLong: 0, candidates: 0 };
    if (!start) return { units, stats };

    const groups = new Map();
    const visibility = new Map();
    let counter = 0;

    const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const value = node.nodeValue;
        if (!value || !value.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (isSkipped(parent)) return NodeFilter.FILTER_REJECT;
        // 不在这里按“是否含字母”过滤：标点/数字常与文字同属一段，
        // 需要保留在带标记的文本中；整段是否值得翻译在分组后统一判断。
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let textNode;
    while ((textNode = walker.nextNode())) {
      const parent = textNode.parentElement;
      if (!parent) continue;
      const owner = parent.closest(CANDIDATE_SELECTOR);
      if (!owner || owner === start || owner === document.documentElement) continue;
      if (isSkipped(owner)) continue;
      if (!isVisible(owner, visibility)) continue;
      if (!groups.has(owner)) groups.set(owner, []);
      groups.get(owner).push(textNode);
    }

    for (const [owner, textNodes] of groups) {
      stats.candidates += 1;
      const ownSet = new Set(textNodes);
      const built = buildMarkedText(owner, ownSet);
      if (!built.markedText || !hasLetters(built.markedText)) continue;
      if (built.markedText.length < 2) continue;
      if (built.markedText.length > limit) {
        stats.tooLong += 1;
        continue;
      }
      const plainText = stripMarkers(built.markedText).replace(/\s+/g, ' ').trim();
      if (!plainText || isBoringText(plainText)) continue;
      counter += 1;
      units.push({
        id: 'u' + counter,
        element: owner,
        tag: owner.tagName,
        markedText: built.markedText,
        plainText,
        tagMap: built.tagMap,
        hasNested: Boolean(owner.querySelector(CANDIDATE_SELECTOR)),
        textLength: built.markedText.length
      });
    }

    return { units, stats };
  }

  DST.segmenter = {
    collect,
    CANDIDATE_TAGS,
    CANDIDATE_SELECTOR,
    INLINE_MARK_TAGS,
    MAX_TEXT_LENGTH
  };

  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
