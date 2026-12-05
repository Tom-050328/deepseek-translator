/*
 * 内容脚本：页面翻译、划词翻译、输入框翻译、自动翻译。
 */
(function (root) {
  'use strict';

  const DST = root.DST;
  if (!DST || !DST.ui || !DST.segmenter || !DST.renderer) return;
  if (root.__DST_CONTENT_READY__) return;
  root.__DST_CONTENT_READY__ = true;

  const { MSG, DEFAULTS, PORT_NAME } = DST;
  const utils = DST.utils;
  const segmenter = DST.segmenter;
  const renderer = DST.renderer;

  const MAX_SELECTION_LENGTH = 8000;

  const state = {
    phase: 'idle',
    runId: 0,
    activeRun: 0,
    units: [],
    records: new Map(),
    done: 0,
    total: 0,
    failed: [],
    error: '',
    targetLang: DEFAULTS.targetLang,
    mode: DEFAULTS.displayMode
  };

  let ui = null;
  let settings = null;
  let configured = false;
  let badgeTimer = null;
  let panelPort = null;
  let panelRequestId = 0;
  let panelOriginal = '';
  let panelInput = null;
  let lastSelection = null;
  let spaceCount = 0;
  let lastSpaceAt = 0;
  let spaceTarget = null;

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const error = chrome.runtime.lastError;
          if (error) resolve({ ok: false, error: error.message });
          else resolve(response || { ok: false, error: '扩展后台没有响应' });
        });
      } catch (e) {
        resolve({ ok: false, error: String((e && e.message) || e) });
      }
    });
  }

  async function refreshSettings() {
    const response = await send({ type: MSG.GET_CONTENT_SETTINGS });
    if (response && response.ok && response.settings) {
      settings = response.settings;
      configured = Boolean(response.configured);
    } else if (!settings) {
      settings = utils.publicSettings(DEFAULTS);
      configured = false;
    }
    return response;
  }

  function targetLabel(code) {
    const item = DST.LANGUAGES.find((lang) => lang.code === (code || settings.targetLang));
    return item ? item.label : '译文';
  }

  function pageContext() {
    const title = String(document.title || '').trim();
    const host = String(location.hostname || '');
    const value = [title, host].filter(Boolean).join(' | ');
    return utils.truncate(value, 200);
  }

  function pageState() {
    return {
      phase: state.phase,
      done: state.done,
      total: state.total,
      failed: state.failed.length,
      error: state.error,
      targetLang: state.targetLang,
      mode: state.mode,
      translated: state.records.size,
      configured
    };
  }

  function sendBadgeNow() {
    if (badgeTimer) {
      clearTimeout(badgeTimer);
      badgeTimer = null;
    }
    send({
      type: MSG.PAGE_STATUS,
      phase: state.phase,
      done: state.done,
      total: state.total,
      error: state.error
    });
  }

  function queueBadge() {
    if (badgeTimer) return;
    badgeTimer = setTimeout(() => {
      badgeTimer = null;
      send({
        type: MSG.PAGE_STATUS,
        phase: state.phase,
        done: state.done,
        total: state.total,
        error: state.error
      });
    }, 180);
  }

  function updateProgressUI() {
    ui.showStatus({
      phase: 'translating',
      done: state.done,
      total: state.total,
      onAction: stopTranslation
    });
    queueBadge();
  }

  function dedupeFailures(failures) {
    const seen = new Set();
    const out = [];
    for (const failure of failures || []) {
      const unit = failure && failure.unit;
      if (!unit || seen.has(unit.id)) continue;
      if (!unit.element || !unit.element.isConnected) continue;
      seen.add(unit.id);
      out.push(failure);
    }
    return out;
  }

  /**
   * 执行一批翻译请求（并发池）。返回失败列表与首个错误信息。
   */
  async function runBatches(batches, runId) {
    const queue = batches.slice();
    const concurrency = Math.max(1, Math.min(4, Number(settings && settings.concurrency) || 2));
    const failures = [];
    let firstError = '';
    let stop = false;

    async function worker() {
      while (!stop && queue.length) {
        if (state.runId !== runId || state.phase !== 'translating') {
          stop = true;
          return;
        }
        const batch = queue.shift();
        if (!batch || !batch.length) continue;
        try {
          const response = await send({
            type: MSG.TRANSLATE_BATCH,
            runId,
            targetLang: state.targetLang,
            context: pageContext(),
            items: batch.map((unit) => ({ id: unit.id, text: unit.markedText }))
          });
          if (state.runId !== runId) return;
          if (!response || !response.ok) {
            throw new Error((response && response.error) || '扩展后台没有响应，请刷新页面后重试');
          }
          const translations = response.translations || {};
          for (const unit of batch) {
            const text = translations[unit.id];
            if (typeof text === 'string' && text.trim()) {
              const ok = renderUnit(unit, text);
              if (ok) state.done += 1;
              else failures.push({ unit, error: '译文渲染失败' });
            } else {
              failures.push({ unit, error: '模型未返回该段译文' });
            }
          }
        } catch (error) {
          if (state.runId !== runId) return;
          if (error && error.name === 'AbortError') return;
          if (!firstError) firstError = String((error && error.message) || error);
          for (const unit of batch) failures.push({ unit, error: firstError });
        }
        updateProgressUI();
      }
    }

    const workerCount = Math.min(concurrency, Math.max(1, queue.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return { failures, error: firstError };
  }

  function finalizeRun(result) {
    const failures = dedupeFailures(result.failures);
    state.failed = failures;
    state.error = result.error || (failures.length ? `有 ${failures.length} 段未能翻译` : '');

    if (failures.length) {
      state.phase = 'error';
      ui.showStatus({
        phase: 'error',
        message: state.error || `有 ${failures.length} 段未能翻译`,
        onAction: retryFailed
      });
      if (state.records.size === 0) {
        ui.toast(state.error || '翻译失败，请稍后重试', 'error', 6000);
      } else {
        ui.toast(`部分段落未能翻译（${failures.length} 段），可点击右下角重试`, 'error', 4200);
      }
    } else {
      state.phase = 'translated';
      ui.showStatus({ phase: 'translated', done: state.done, total: state.total });
      if (state.records.size === 0) {
        ui.toast('页面内容似乎已经是目标语言，未插入译文', 'info', 3000);
      }
    }
    sendBadgeNow();
  }

  async function translatePage() {
    if (state.phase === 'translating') return { ok: false, error: '正在翻译中' };
    if (state.records.size || state.phase !== 'idle') restorePage(false);

    await refreshSettings();
    if (!configured) {
      ui.toast('尚未配置 DeepSeek API Key，请点击扩展图标 → 设置', 'error', 6000);
      return { ok: false, error: '尚未配置 API Key' };
    }

    let collected;
    try {
      collected = segmenter.collect(document.body);
    } catch (error) {
      ui.toast('页面结构解析失败：' + utils.toErrorMessage(error), 'error', 5000);
      return { ok: false, error: String(error) };
    }
    const units = collected.units;
    if (!units.length) {
      ui.toast('没有找到可翻译的文本', 'info', 2800);
      return { ok: false, error: '没有可翻译的文本' };
    }

    state.units = units;
    state.records.clear();
    state.failed = [];
    state.error = '';
    state.done = 0;
    state.total = units.length;
    state.targetLang = settings.targetLang;
    state.mode = settings.displayMode;
    state.phase = 'translating';
    state.runId += 1;
    state.activeRun = state.runId;

    const runId = state.runId;
    const unitById = new Map(units.map((unit) => [unit.id, unit]));
    const batches = DST.batcher
      .splitIntoBatches(
        units.map((unit) => ({ id: unit.id, text: unit.markedText })),
        { maxChars: settings.batchCharLimit, maxItems: settings.batchMaxItems }
      )
      .map((batch) => batch.map((item) => unitById.get(item.id)).filter(Boolean));

    updateProgressUI();
    sendBadgeNow();
    if (collected.stats.tooLong) {
      console.info(`[深译] ${collected.stats.tooLong} 段文本超过单段上限，已跳过`);
    }

    const result = await runBatches(batches, runId);
    if (state.runId !== runId) return { ok: false, error: '已取消' };
    finalizeRun(result);
    return { ok: true };
  }

  function renderUnit(unit, translatedMarked) {
    if (!unit || !unit.element || !unit.element.isConnected) return false;
    if (state.records.has(unit.id)) return true;
    const plain = renderer.plainTextOf(translatedMarked);
    if (!plain) return false;
    // 模型原样返回（页面已是目标语言 / 专有名词），不再插入重复内容。
    if (plain === unit.plainText) return true;

    const tag = unit.tag;
    const replaceMode = state.mode === 'replace';
    const forceEmbed =
      tag === 'BUTTON' ||
      tag === 'LABEL' ||
      (replaceMode && (tag === 'TD' || tag === 'TH' || tag === 'SUMMARY'));

    let placement = 'sibling';
    if (forceEmbed) placement = 'embedded';
    else if (renderer.INSIDE_TAGS.has(tag)) placement = 'inside';

    const node = renderer.createTranslationNode(unit.element, translatedMarked, unit.tagMap, {
      placement,
      style: settings.translationStyle,
      targetLang: state.targetLang
    });
    if (!node) return false;
    node.setAttribute('data-dst-unit', unit.id);

    const record = { kind: 'sibling', node, element: unit.element };
    try {
      if (forceEmbed) {
        unit.element.appendChild(node);
        record.kind = 'inside';
      } else if (replaceMode && !unit.hasNested) {
        unit.element.classList.add('dst-original-hidden');
        unit.element.insertAdjacentElement('afterend', node);
        record.kind = 'hidden';
      } else if (renderer.INSIDE_TAGS.has(tag)) {
        if (state.mode === 'above') unit.element.insertBefore(node, unit.element.firstChild);
        else unit.element.appendChild(node);
        record.kind = 'inside';
      } else if (state.mode === 'above') {
        unit.element.insertAdjacentElement('beforebegin', node);
        record.kind = 'sibling';
      } else {
        unit.element.insertAdjacentElement('afterend', node);
        record.kind = 'sibling';
      }
    } catch (error) {
      console.warn('[深译] 插入译文失败：', error);
      if (node.parentNode) node.remove();
      unit.element.classList.remove('dst-original-hidden');
      return false;
    }

    state.records.set(unit.id, record);
    return true;
  }

  function restorePage(showToast) {
    const hadContent = state.records.size > 0 || state.phase !== 'idle';
    if (state.activeRun) {
      send({ type: MSG.CANCEL_RUN, runId: state.activeRun });
    }
    state.runId += 1;
    state.activeRun = 0;

    for (const record of state.records.values()) {
      try {
        if (record.node && record.node.parentNode) record.node.remove();
        if (record.kind === 'hidden' && record.element) record.element.classList.remove('dst-original-hidden');
      } catch (e) {
        // 元素可能已被页面移除
      }
    }
    // 安全兜底：清理可能残留的译文节点
    document.querySelectorAll('.dst-translation').forEach((node) => node.remove());
    document.querySelectorAll('.dst-original-hidden').forEach((node) => node.classList.remove('dst-original-hidden'));

    state.records.clear();
    state.units = [];
    state.failed = [];
    state.done = 0;
    state.total = 0;
    state.error = '';
    state.phase = 'idle';
    ui.hideStatus();
    ui.hideTrigger();
    sendBadgeNow();
    if (showToast && hadContent) ui.toast('已恢复原文', 'success', 1600);
    return { ok: true };
  }

  function stopTranslation() {
    restorePage(true);
  }

  async function retryFailed() {
    if (state.phase === 'translating') return { ok: false, error: '正在翻译中' };
    if (!state.failed.length) return { ok: false, error: '没有需要重试的段落' };
    await refreshSettings();
    if (!configured) {
      ui.toast('尚未配置 DeepSeek API Key，请先在设置中填写', 'error', 5000);
      return { ok: false, error: '尚未配置 API Key' };
    }

    const retryUnits = dedupeFailures(state.failed)
      .map((failure) => failure.unit)
      .filter((unit) => !state.records.has(unit.id));
    if (!retryUnits.length) {
      state.failed = [];
      state.phase = state.records.size ? 'translated' : 'idle';
      ui.hideStatus();
      return { ok: true };
    }

    state.failed = [];
    state.error = '';
    state.phase = 'translating';
    state.total = state.done + retryUnits.length;
    state.runId += 1;
    state.activeRun = state.runId;
    const runId = state.runId;
    const unitById = new Map(retryUnits.map((unit) => [unit.id, unit]));
    const batches = DST.batcher
      .splitIntoBatches(
        retryUnits.map((unit) => ({ id: unit.id, text: unit.markedText })),
        { maxChars: settings.batchCharLimit, maxItems: settings.batchMaxItems }
      )
      .map((batch) => batch.map((item) => unitById.get(item.id)).filter(Boolean));

    updateProgressUI();
    const result = await runBatches(batches, runId);
    if (state.runId !== runId) return { ok: false, error: '已取消' };
    finalizeRun(result);
    return { ok: true };
  }

  async function togglePage() {
    if (state.phase === 'translating') return restorePage(true);
    if (state.phase === 'translated') return restorePage(true);
    if (state.phase === 'error' && state.records.size > 0) return restorePage(true);
    return translatePage();
  }

  /* ------------------------------------------------------------------ */
  /* 划词 / 输入框面板                                                   */
  /* ------------------------------------------------------------------ */

  function abortPanelStream() {
    panelRequestId += 1;
    if (panelPort) {
      try {
        panelPort.postMessage({ type: MSG.STREAM_ABORT });
      } catch (e) {
        // ignore
      }
      try {
        panelPort.disconnect();
      } catch (e) {
        // ignore
      }
      panelPort = null;
    }
  }

  function streamPanelText(text) {
    abortPanelStream();
    const requestId = ++panelRequestId;
    ui.setPanelLoading('正在翻译…');

    let port;
    try {
      port = chrome.runtime.connect({ name: PORT_NAME });
    } catch (error) {
      ui.setPanelError('扩展后台不可用，请刷新页面后重试。');
      return;
    }
    panelPort = port;
    let settled = false;

    port.onMessage.addListener((message) => {
      if (requestId !== panelRequestId) return;
      if (!message || !message.type) return;
      if (message.type === MSG.STREAM_DELTA) {
        ui.setPanelText(message.full || message.text, true);
      } else if (message.type === MSG.STREAM_REASONING) {
        ui.setPanelReasoning();
      } else if (message.type === MSG.STREAM_DONE) {
        settled = true;
        ui.setPanelText(message.text, false);
        panelPort = null;
        try {
          port.disconnect();
        } catch (e) {
          // ignore
        }
      } else if (message.type === MSG.STREAM_ERROR) {
        settled = true;
        ui.setPanelError(message.error || '翻译失败，请稍后再试');
        panelPort = null;
        try {
          port.disconnect();
        } catch (e) {
          // ignore
        }
      }
    });

    port.onDisconnect.addListener(() => {
      if (requestId !== panelRequestId) return;
      panelPort = null;
      if (!settled) ui.setPanelError('与扩展后台的连接已中断，请重试。');
    });

    try {
      port.postMessage({
        type: MSG.STREAM_START,
        text,
        targetLang: settings ? settings.targetLang : DEFAULTS.targetLang,
        context: pageContext()
      });
    } catch (error) {
      ui.setPanelError('无法连接扩展后台，请刷新页面后重试。');
    }
  }

  async function openPanelForText(text, options) {
    const opts = options || {};
    const value = String(text || '').trim();
    if (!value) {
      ui.toast('没有可翻译的文本', 'info');
      return;
    }
    if (value.length > MAX_SELECTION_LENGTH) {
      ui.toast(`文本过长（${value.length} 字），请控制在 ${MAX_SELECTION_LENGTH} 字以内`, 'error', 5000);
      return;
    }
    await refreshSettings();
    if (!configured) {
      ui.toast('尚未配置 DeepSeek API Key，请点击扩展图标 → 设置', 'error', 5500);
      return;
    }
    ui.hideTrigger();
    panelOriginal = value;
    panelInput = opts.inputEl || null;
    ui.openPanel({
      original: value,
      anchorRect: opts.anchorRect || null,
      langLabel: targetLabel(settings.targetLang),
      canReplace: Boolean(opts.inputEl),
      sourceLabel: opts.sourceLabel || '划词翻译'
    });
    streamPanelText(value);
  }

  function retryPanel() {
    if (!panelOriginal) return;
    streamPanelText(panelOriginal);
  }

  function setNativeValue(element, value) {
    try {
      const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
      if (descriptor && descriptor.set) descriptor.set.call(element, value);
      else element.value = value;
    } catch (e) {
      element.value = value;
    }
    element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function replaceInputWithPanel(text) {
    if (!panelInput || !panelInput.isConnected) {
      ui.toast('输入框已不存在', 'error');
      return;
    }
    setNativeValue(panelInput, text);
    ui.toast('已替换输入框内容', 'success');
    ui.closePanel();
  }

  function selectionRect(selection) {
    try {
      if (!selection || selection.rangeCount === 0) return null;
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect && (rect.width || rect.height)) return rect;
      const rects = range.getClientRects();
      if (rects && rects.length) return rects[rects.length - 1];
    } catch (e) {
      // ignore
    }
    return null;
  }

  function selectionInsideEditable(selection) {
    try {
      const node = selection.anchorNode;
      const element = node && (node.nodeType === 1 ? node : node.parentElement);
      return Boolean(element && element.closest('[contenteditable]:not([contenteditable="false"]), input, textarea'));
    } catch (e) {
      return false;
    }
  }

  function handleMouseUp(event) {
    if (ui.containsEvent(event)) return;
    if (event.button !== 0) return;
    if (!settings || !settings.selectionToolbar) return;
    const target = event.target;
    if (target && target.closest && target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) {
      ui.hideTrigger();
      return;
    }
    setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        ui.hideTrigger();
        return;
      }
      const text = String(selection.toString() || '').trim();
      if (text.length < 2 || text.length > MAX_SELECTION_LENGTH) {
        ui.hideTrigger();
        return;
      }
      if (selectionInsideEditable(selection)) {
        ui.hideTrigger();
        return;
      }
      const rect = selectionRect(selection);
      if (!rect) {
        ui.hideTrigger();
        return;
      }
      lastSelection = { text, rect };
      ui.showTrigger(rect, () => {
        if (!lastSelection) return;
        openPanelForText(lastSelection.text, { anchorRect: lastSelection.rect, sourceLabel: '划词翻译' });
      });
    }, 30);
  }

  function isTextInput(element) {
    if (!element) return false;
    if (element instanceof HTMLTextAreaElement) return !element.disabled && !element.readOnly;
    if (element instanceof HTMLInputElement) {
      const type = (element.type || 'text').toLowerCase();
      return ['text', 'search', 'url', 'email', 'tel', ''].includes(type) && !element.disabled && !element.readOnly;
    }
    return false;
  }

  async function translateCurrentSelection() {
    const active = document.activeElement;
    if (isTextInput(active)) {
      let text = '';
      try {
        const start = active.selectionStart;
        const end = active.selectionEnd;
        if (typeof start === 'number' && typeof end === 'number' && end > start) text = active.value.slice(start, end);
      } catch (e) {
        // ignore
      }
      if (!text.trim()) text = active.value;
      if (text.trim()) {
        const rect = active.getBoundingClientRect();
        await openPanelForText(text, { anchorRect: rect, inputEl: active, sourceLabel: '输入框翻译' });
      } else {
        ui.toast('输入框是空的', 'info');
      }
      return;
    }

    const selection = window.getSelection();
    const text = selection ? String(selection.toString() || '').trim() : '';
    if (!text) {
      ui.toast('请先选中要翻译的文本', 'info');
      return;
    }
    await openPanelForText(text, { anchorRect: selectionRect(selection), sourceLabel: '划词翻译' });
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      ui.hideTrigger();
      ui.closePanel();
      return;
    }
    if (event.isComposing) return;
    if (event.key !== ' ' || event.ctrlKey || event.metaKey || event.altKey) {
      if (event.key !== ' ') {
        spaceCount = 0;
        spaceTarget = null;
      }
      return;
    }
    if (!settings || !settings.inputTranslation) return;
    const target = event.target;
    if (!isTextInput(target)) return;

    const now = Date.now();
    if (spaceTarget !== target || now - lastSpaceAt > 900) {
      spaceTarget = target;
      spaceCount = 0;
    }
    lastSpaceAt = now;
    spaceCount += 1;
    if (spaceCount < 3) return;

    spaceCount = 0;
    const value = String(target.value || '').replace(/[ \t\u00a0]+$/, '');
    if (value.trim().length < 2 || !utils.hasLetters(value)) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    openPanelForText(value, { anchorRect: rect, inputEl: target, sourceLabel: '输入框翻译' });
  }

  function setupInteraction() {
    document.addEventListener('mouseup', handleMouseUp, true);
    document.addEventListener(
      'mousedown',
      (event) => {
        if (ui.containsEvent(event)) return;
        ui.hideTrigger();
        if (ui.isPanelOpen()) ui.closePanel();
      },
      true
    );
    document.addEventListener(
      'scroll',
      () => {
        ui.hideTrigger();
      },
      true
    );
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('selectionchange', () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) ui.hideTrigger();
    });
  }

  function setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {      if (!message || typeof message.type !== 'string') return false;

      if (message.type === MSG.GET_PAGE_STATE) {
        sendResponse(pageState());
        return false;
      }
      if (message.type === MSG.TOGGLE_PAGE) {
        togglePage().catch((error) => console.warn('[深译] 切换翻译失败：', error));
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === MSG.TRANSLATE_PAGE) {
        translatePage().catch((error) => console.warn('[深译] 翻译失败：', error));
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === MSG.RESTORE_PAGE) {
        sendResponse(restorePage(true));
        return false;
      }
      if (message.type === MSG.RETRY_FAILED) {
        retryFailed().catch((error) => console.warn('[深译] 重试失败：', error));
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === MSG.TRANSLATE_CURRENT_SELECTION) {
        translateCurrentSelection().catch((error) => console.warn('[深译] 划词翻译失败：', error));
        sendResponse({ ok: true });
        return true;
      }
      if (message.type === MSG.TRANSLATE_TEXT && message.text) {
        openPanelForText(message.text, { sourceLabel: '划词翻译' }).catch((error) =>
          console.warn('[深译] 面板翻译失败：', error)
        );
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === 'DST_TOAST') {
        ui.toast(message.message || '', message.kind || 'info');
        return false;
      }
      return false;
    });
  }

  async function setupAutoTranslate() {
    const response = await refreshSettings();
    if (!response || !response.ok || !configured) return;
    if (!settings || !settings.autoTranslateSites) return;
    const target = {
      hostname: location.hostname,
      pathname: location.pathname,
      search: location.search
    };
    if (utils.matchSiteList(settings.excludeSites, target)) return;
    if (!utils.matchSiteList(settings.autoTranslateSites, target)) return;
    setTimeout(() => {
      if (state.phase !== 'idle') return;
      if (document.visibilityState !== 'visible') return;
      translatePage().catch((error) => console.warn('[深译] 自动翻译失败：', error));
    }, 1000);
  }

  function init() {
    if (root.top !== root) return; // 只在顶层页面运行 UI
    ui = DST.ui.create();
    ui.setPanelHandlers({
      onRetry: retryPanel,
      onReplace: replaceInputWithPanel,
      onClose: () => {
        abortPanelStream();
        panelInput = null;
        panelOriginal = '';
      }
    });
    setupMessageListener();
    setupInteraction();
    sendBadgeNow();
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[DST.STORAGE_KEYS.settings]) {
          refreshSettings().catch(() => {});
        }
      });
    } catch (e) {
      // 某些宿主环境不提供 storage 事件
    }
    refreshSettings().catch(() => {});
    setupAutoTranslate().catch(() => {});
  }

  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init, { once: true });
})(typeof globalThis !== 'undefined' ? globalThis : this);
