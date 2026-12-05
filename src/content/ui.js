/*
 * 页面内 UI（Shadow DOM 隔离）：译文状态条、划词翻译按钮、翻译面板、Toast。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});

  const CSS = `
:host {
  all: initial;
  --dst-brand: #4d6bfe;
  --dst-brand-2: #7a5cff;
  --dst-bg: #ffffff;
  --dst-soft: #f5f6fb;
  --dst-text: #1b1c22;
  --dst-muted: #6b7280;
  --dst-line: rgba(20, 22, 35, 0.10);
  --dst-shadow: 0 18px 50px rgba(20, 24, 60, 0.18), 0 2px 8px rgba(20, 24, 60, 0.08);
  --dst-danger: #d93036;
  --dst-ok: #18a058;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  color: var(--dst-text);
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  :host {
    --dst-bg: #1c1d25;
    --dst-soft: #252732;
    --dst-text: #eef0f7;
    --dst-muted: #9aa0b4;
    --dst-line: rgba(255, 255, 255, 0.12);
    --dst-shadow: 0 20px 55px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.35);
    --dst-danger: #ff6b6b;
    --dst-ok: #3ecf8e;
  }
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button { font-family: inherit; cursor: pointer; }
.panel, .status, .toast, .trigger { pointer-events: auto; }

/* ---------- 划词按钮 ---------- */
.trigger {
  position: fixed;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 2px solid rgba(255, 255, 255, 0.92);
  border-radius: 50%;
  background: linear-gradient(135deg, var(--dst-brand), var(--dst-brand-2));
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6px 18px rgba(77, 107, 254, 0.42);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
  z-index: 3;
}
.trigger:hover { transform: scale(1.08); box-shadow: 0 8px 22px rgba(77, 107, 254, 0.55); }
.trigger:active { transform: scale(0.96); }

/* ---------- 翻译面板 ---------- */
.panel {
  position: fixed;
  width: 380px;
  min-height: 190px;
  max-height: min(72vh, 560px);
  display: flex;
  flex-direction: column;
  background: var(--dst-bg);
  border: 1px solid var(--dst-line);
  border-radius: 16px;
  box-shadow: var(--dst-shadow);
  overflow: hidden;
  animation: dst-pop 0.16s ease-out;
  z-index: 4;
}
@keyframes dst-pop {
  from { opacity: 0; transform: translateY(5px) scale(0.99); }
  to { opacity: 1; transform: none; }
}
.panel-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 12px;
  border-bottom: 1px solid var(--dst-line);
  background: linear-gradient(180deg, rgba(77, 107, 254, 0.05), transparent);
}
.logo {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: linear-gradient(135deg, var(--dst-brand), var(--dst-brand-2));
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 3px 9px rgba(77, 107, 254, 0.35);
}
.titles { display: flex; flex-direction: column; min-width: 0; margin-right: auto; }
.panel-title { font-size: 13px; font-weight: 650; letter-spacing: 0.01em; }
.panel-sub { font-size: 10.5px; color: var(--dst-muted); margin-top: 1px; }
.panel-lang {
  flex: none;
  font-size: 11px;
  color: var(--dst-brand);
  background: rgba(77, 107, 254, 0.10);
  border-radius: 999px;
  padding: 3px 8px;
  white-space: nowrap;
}
.icon-btn {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dst-muted);
  font-size: 14px;
  line-height: 1;
}
.icon-btn:hover { background: var(--dst-soft); color: var(--dst-text); }
.panel-body {
  padding: 11px 14px 10px;
  overflow: auto;
  flex: 1 1 auto;
  min-height: 0;
}
.orig {
  color: var(--dst-muted);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 3.6em;
  overflow: hidden;
  border-left: 2px solid var(--dst-line);
  padding-left: 9px;
  cursor: pointer;
  margin-bottom: 9px;
}
.panel.expanded .orig { max-height: 30vh; overflow: auto; }
.result {
  font-size: 14px;
  line-height: 1.68;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dst-text);
  min-height: 2.6em;
  max-height: 36vh;
  overflow: auto;
  scroll-behavior: smooth;
}
.result[data-state="loading"] { color: var(--dst-muted); animation: dst-pulse 1.2s ease-in-out infinite; }
.result[data-state="error"] { color: var(--dst-danger); font-size: 12.5px; animation: none; }
.result.streaming::after {
  content: "";
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 2px;
  vertical-align: -0.12em;
  background: var(--dst-brand);
  animation: dst-blink 0.9s step-end infinite;
}
@keyframes dst-pulse { 0%, 100% { opacity: 0.6; } 50% { opacity: 1; } }
@keyframes dst-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
.panel-foot {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 7px 9px;
  border-top: 1px solid var(--dst-line);
  background: var(--dst-soft);
}
.ghost {
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--dst-muted);
  font-size: 12px;
  padding: 5px 9px;
  transition: background 0.12s ease, color 0.12s ease;
}
.ghost:hover:not(:disabled) { background: var(--dst-bg); color: var(--dst-text); }
.ghost:disabled { opacity: 0.38; cursor: default; }
.spacer { flex: 1; }
.brand { font-size: 9.5px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--dst-muted); padding-right: 4px; }

/* ---------- 状态条 ---------- */
.status {
  position: fixed;
  right: 16px;
  bottom: 16px;
  width: 250px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--dst-bg);
  border: 1px solid var(--dst-line);
  border-radius: 13px;
  box-shadow: var(--dst-shadow);
  animation: dst-pop 0.16s ease-out;
  z-index: 5;
}
.status-icon {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid var(--dst-line);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  color: #fff;
}
.status[data-phase="translating"] .status-icon {
  border-color: rgba(77, 107, 254, 0.22);
  border-top-color: var(--dst-brand);
  animation: dst-spin 0.8s linear infinite;
}
.status[data-phase="translated"] .status-icon { background: var(--dst-ok); border-color: var(--dst-ok); }
.status[data-phase="translated"] .status-icon::after { content: "✓"; }
.status[data-phase="error"] .status-icon { background: var(--dst-danger); border-color: var(--dst-danger); }
.status[data-phase="error"] .status-icon::after { content: "!"; }
@keyframes dst-spin { to { transform: rotate(360deg); } }
.status-main { flex: 1; min-width: 0; }
.status-text {
  font-size: 12px;
  font-weight: 550;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.status-bar {
  height: 3px;
  margin-top: 5px;
  border-radius: 999px;
  background: var(--dst-line);
  overflow: hidden;
}
.status-bar i {
  display: block;
  height: 100%;
  width: 0;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--dst-brand), var(--dst-brand-2));
  transition: width 0.25s ease;
}
.status[data-phase="translated"] .status-bar,
.status[data-phase="error"] .status-bar { display: none; }
.status-action {
  flex: none;
  border: 0;
  background: transparent;
  color: var(--dst-brand);
  font-size: 12px;
  font-weight: 600;
  padding: 4px 2px;
}
.status-action:hover { text-decoration: underline; }

/* ---------- Toast ---------- */
.toast {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  max-width: min(86vw, 460px);
  padding: 9px 15px;
  border-radius: 10px;
  background: rgba(24, 25, 33, 0.95);
  color: #fff;
  font-size: 12.5px;
  line-height: 1.5;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
  animation: dst-toast 0.18s ease-out;
  z-index: 6;
}
.toast[data-type="error"] { background: rgba(190, 34, 42, 0.97); }
.toast[data-type="success"] { background: rgba(18, 128, 78, 0.97); }
@keyframes dst-toast {
  from { opacity: 0; transform: translate(-50%, 6px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}
`;

  const TEMPLATE = `
<button class="trigger" type="button" title="翻译选中文本" aria-label="翻译选中文本" hidden>译</button>
<div class="panel" hidden>
  <div class="panel-head">
    <span class="logo">译</span>
    <div class="titles">
      <span class="panel-title">DeepSeek 翻译</span>
      <span class="panel-sub">划词翻译</span>
    </div>
    <span class="panel-lang"></span>
    <button class="icon-btn" type="button" data-action="close" title="关闭（Esc）" aria-label="关闭">✕</button>
  </div>
  <div class="panel-body">
    <div class="orig" title="点击展开 / 收起原文"></div>
    <div class="result" data-state="loading">正在翻译…</div>
  </div>
  <div class="panel-foot">
    <button class="ghost" type="button" data-action="copy" disabled>复制</button>
    <button class="ghost" type="button" data-action="retry">重译</button>
    <button class="ghost" type="button" data-action="replace" hidden>替换输入框</button>
    <span class="spacer"></span>
    <span class="brand">DeepSeek</span>
  </div>
</div>
<div class="status" hidden data-phase="translating">
  <span class="status-icon"></span>
  <div class="status-main">
    <div class="status-text">翻译中</div>
    <div class="status-bar"><i></i></div>
  </div>
  <button class="status-action" type="button" data-action="status" hidden>停止</button>
</div>
<div class="toast" hidden data-type="info"></div>
`;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // 非安全上下文或不支持剪贴板 API 时回退
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', 'readonly');
      area.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
      document.documentElement.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (e) {
        ok = false;
      }
      area.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  function ensureHost() {
    let host = document.getElementById('dst-ui-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'dst-ui-host';
      (document.documentElement || document.body).appendChild(host);
    }
    host.style.cssText =
      'all: initial !important; position: fixed !important; inset: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; display: block !important;';
    if (!host.shadowRoot) host.attachShadow({ mode: 'open' });
    return host;
  }

  function applyStyles(shadow) {
    try {
      if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet === 'function') {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS);
        shadow.adoptedStyleSheets = [sheet];
        return;
      }
    } catch (e) {
      // 回退到 <style>
    }
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);
  }

  function create() {
    const host = ensureHost();
    const shadow = host.shadowRoot;
    if (!shadow.querySelector('.panel')) {
      // ShadowRoot 没有 insertAdjacentHTML：先写入模板，再挂样式表。
      shadow.innerHTML = TEMPLATE;
      applyStyles(shadow);
    }

    const panel = shadow.querySelector('.panel');
    const panelSub = shadow.querySelector('.panel-sub');
    const panelLang = shadow.querySelector('.panel-lang');
    const orig = shadow.querySelector('.orig');
    const result = shadow.querySelector('.result');
    const copyButton = shadow.querySelector('[data-action="copy"]');
    const replaceButton = shadow.querySelector('[data-action="replace"]');
    const retryButton = shadow.querySelector('[data-action="retry"]');
    const trigger = shadow.querySelector('.trigger');
    const status = shadow.querySelector('.status');
    const statusText = shadow.querySelector('.status-text');
    const statusBar = shadow.querySelector('.status-bar i');
    const statusAction = shadow.querySelector('.status-action');
    const toastEl = shadow.querySelector('.toast');

    let statusTimer = null;
    let toastTimer = null;
    let statusHandler = null;
    let triggerHandler = null;
    let panelText = '';
    let panelAnchor = null;
    let panelCanReplace = false;
    const handlers = { onRetry: null, onReplace: null, onClose: null };

    function hideToast() {
      toastEl.hidden = true;
    }

    function toast(message, type, timeout) {
      toastEl.textContent = String(message || '');
      toastEl.dataset.type = type || 'info';
      toastEl.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(hideToast, timeout || (type === 'error' ? 4800 : 2600));
    }

    function hideStatus() {
      if (statusTimer) {
        clearTimeout(statusTimer);
        statusTimer = null;
      }
      status.hidden = true;
      statusHandler = null;
    }

    function showStatus(options) {
      const opts = options || {};
      if (statusTimer) {
        clearTimeout(statusTimer);
        statusTimer = null;
      }
      status.hidden = false;
      status.dataset.phase = opts.phase || 'translating';
      const done = Math.max(0, Number(opts.done) || 0);
      const total = Math.max(0, Number(opts.total) || 0);
      const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      statusHandler = opts.onAction || null;

      if (opts.phase === 'translated') {
        statusText.textContent = opts.message || `已翻译 ${done} 段`;
        statusBar.style.width = '100%';
        statusAction.hidden = true;
        statusTimer = setTimeout(hideStatus, opts.timeout || 3200);
        return;
      }
      if (opts.phase === 'error') {
        statusText.textContent = opts.message || '翻译失败，点击重试';
        statusBar.style.width = '0%';
        statusAction.textContent = opts.actionLabel || '重试';
        statusAction.hidden = !statusHandler;
        return;
      }
      statusText.textContent = opts.message || `翻译中 ${done}/${total}`;
      statusBar.style.width = percent + '%';
      statusAction.textContent = opts.actionLabel || '停止';
      statusAction.hidden = !statusHandler;
    }

    function positionPanel(anchorRect) {
      if (panel.hidden) return;
      const margin = 8;
      const width = Math.min(400, Math.max(280, window.innerWidth - margin * 2));
      panel.style.width = width + 'px';
      const rect = panel.getBoundingClientRect();
      const height = Math.min(rect.height || 220, window.innerHeight - margin * 2);
      let left = anchorRect ? anchorRect.left : (window.innerWidth - width) / 2;
      let top = anchorRect ? anchorRect.bottom + 10 : 24;
      left = clamp(left, margin, window.innerWidth - width - margin);
      if (top + height > window.innerHeight - margin) {
        const above = anchorRect ? anchorRect.top - height - 10 : margin;
        top = above >= margin ? above : Math.max(margin, window.innerHeight - height - margin);
      }
      panel.style.left = Math.round(left) + 'px';
      panel.style.top = Math.round(top) + 'px';
    }

    function showTrigger(rect, onClick) {
      if (!rect) return;
      trigger.hidden = false;
      triggerHandler = onClick || null;
      const size = 32;
      let left = rect.right + 6;
      let top = rect.bottom + 6;
      if (left + size > window.innerWidth - 4) left = window.innerWidth - size - 4;
      if (top + size > window.innerHeight - 4) top = rect.top - size - 6;
      trigger.style.left = Math.round(Math.max(4, left)) + 'px';
      trigger.style.top = Math.round(Math.max(4, top)) + 'px';
    }

    function hideTrigger() {
      trigger.hidden = true;
      triggerHandler = null;
    }

    function setPanelText(text, streaming) {
      panelText = String(text || '');
      result.dataset.state = 'ok';
      result.textContent = panelText;
      result.classList.toggle('streaming', Boolean(streaming));
      copyButton.disabled = !panelText;
      replaceButton.disabled = !panelText;
      if (streaming) result.scrollTop = result.scrollHeight;
    }

    function setPanelLoading(message) {
      panelText = '';
      result.dataset.state = 'loading';
      result.classList.remove('streaming');
      result.textContent = message || '正在翻译…';
      copyButton.disabled = true;
      replaceButton.disabled = true;
    }

    function setPanelReasoning() {
      if (result.dataset.state === 'loading') {
        result.textContent = 'DeepSeek 正在思考…';
      }
    }

    function setPanelError(message) {
      panelText = '';
      result.dataset.state = 'error';
      result.classList.remove('streaming');
      result.textContent = String(message || '翻译失败，请稍后再试');
      copyButton.disabled = true;
      replaceButton.disabled = true;
    }

    function openPanel(options) {
      const opts = options || {};
      panel.hidden = false;
      panel.classList.remove('expanded');
      panelSub.textContent = opts.sourceLabel || '划词翻译';
      panelLang.textContent = opts.langLabel || '译文';
      orig.textContent = String(opts.original || '');
      orig.style.display = opts.original ? '' : 'none';
      panelCanReplace = Boolean(opts.canReplace);
      replaceButton.hidden = !panelCanReplace;
      replaceButton.disabled = true;
      copyButton.disabled = true;
      retryButton.disabled = false;
      panelText = '';
      panelAnchor = opts.anchorRect || null;
      setPanelLoading();
      positionPanel(panelAnchor);
      requestAnimationFrame(() => positionPanel(panelAnchor));
    }

    function closePanel() {
      if (panel.hidden) return;
      panel.hidden = true;
      panelText = '';
      panelAnchor = null;
      if (handlers.onClose) handlers.onClose();
    }

    function isPanelOpen() {
      return !panel.hidden;
    }

    function getPanelText() {
      return panelText;
    }

    trigger.addEventListener('mousedown', (event) => {
      // 保住页面选区，避免点击按钮时选区被清空
      event.preventDefault();
      event.stopPropagation();
    });

    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (triggerHandler) triggerHandler();
    });

    shadow.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const actionEl = target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.getAttribute('data-action');
        if (action === 'close') {
          closePanel();
        } else if (action === 'copy') {
          if (panelText) {
            copyText(panelText).then((ok) => {
              if (ok) toast('已复制译文', 'success');
              else toast('复制失败，请手动选择译文', 'error');
            });
          }
        } else if (action === 'retry') {
          if (handlers.onRetry) handlers.onRetry();
        } else if (action === 'replace') {
          if (handlers.onReplace && panelText) handlers.onReplace(panelText);
        } else if (action === 'status') {
          if (statusHandler) statusHandler();
        }
        return;
      }
      if (target.closest('.orig')) {
        panel.classList.toggle('expanded');
        positionPanel(panelAnchor);
      }
    });

    return {
      host,
      toast,
      showStatus,
      hideStatus,
      showTrigger,
      hideTrigger,
      openPanel,
      closePanel,
      isPanelOpen,
      getPanelText,
      setPanelLoading,
      setPanelReasoning,
      setPanelText,
      setPanelError,
      containsEvent(event) {
        return Boolean(event && event.composedPath && event.composedPath().includes(host));
      },
      setPanelHandlers(next) {
        if (!next) return;
        handlers.onRetry = next.onRetry || null;
        handlers.onReplace = next.onReplace || null;
        handlers.onClose = next.onClose || null;
      }
    };
  }

  DST.ui = { create, copyText };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
