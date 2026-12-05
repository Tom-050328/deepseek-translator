/*
 * OpenAI 兼容 SSE 流解析器（无 DOM / 网络依赖，可单测）。
 */
(function (root) {
  'use strict';

  const DST = (root.DST = root.DST || {});

  /**
   * @param {(event: {content?: string, reasoning?: string, finishReason?: string, usage?: object, done?: boolean, raw?: object}) => void} onEvent
   */
  function createSseParser(onEvent) {
    let buffer = '';
    let finished = false;

    function emit(data) {
      if (finished) return;
      const trimmed = data.trim();
      if (!trimmed) return;
      if (trimmed === '[DONE]') {
        finished = true;
        onEvent({ done: true });
        return;
      }
      let payload;
      try {
        payload = JSON.parse(trimmed);
      } catch (e) {
        return; // 忽略无法解析的心跳 / 注释
      }
      if (!payload || typeof payload !== 'object') return;
      if (payload.error) {
        onEvent({ error: payload.error });
        return;
      }
      const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
      if (choice) {
        const delta = choice.delta || {};
        if (typeof delta.content === 'string' && delta.content) {
          onEvent({ content: delta.content, raw: payload });
        }
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
          onEvent({ reasoning: delta.reasoning_content, raw: payload });
        }
        if (choice.finish_reason) {
          onEvent({ finishReason: String(choice.finish_reason), raw: payload });
        }
      }
      if (payload.usage && typeof payload.usage === 'object') {
        onEvent({ usage: payload.usage, raw: payload });
      }
    }

    function handleLine(line) {
      const text = line.replace(/\r$/, '');
      if (!text || text.startsWith(':')) return;
      if (text.startsWith('data:')) {
        emit(text.slice(5).replace(/^ /, ''));
      } else if (text.startsWith('event:')) {
        // 事件名由 data 中的 error 字段处理，这里无需操作。
      }
    }

    return {
      push(chunk) {
        buffer += String(chunk || '');
        let index;
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, index);
          buffer = buffer.slice(index + 1);
          handleLine(line);
        }
      },
      flush() {
        if (buffer.trim()) {
          handleLine(buffer);
          buffer = '';
        }
      },
      reset() {
        buffer = '';
        finished = false;
      },
      get finished() {
        return finished;
      }
    };
  }

  DST.sse = { createSseParser };
  if (typeof module === 'object' && module.exports) module.exports = DST;
})(typeof globalThis !== 'undefined' ? globalThis : this);
