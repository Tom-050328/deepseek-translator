/*
 * 在真实浏览器 DOM 中测试段落提取与译文渲染（由 fixture.html 加载）。
 * 结果写入 #summary / #failures，供 headless Chrome 的 --dump-dom 读取。
 */
(function () {
  'use strict';

  const DST = window.DST;
  const segmenter = DST.segmenter;
  const renderer = DST.renderer;
  const fixture = document.getElementById('fixture');
  const results = [];

  function assert(condition, message) {
    if (!condition) throw new Error(message || 'Assertion failed');
  }

  function assertEqual(actual, expected, message) {
    if (actual !== expected) {
      throw new Error((message || 'assertEqual') + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
    }
  }

  function test(name, fn) {
    try {
      fixture.innerHTML = '';
      fn();
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, message: String((error && error.stack) || error) });
    }
  }

  function mount(html) {
    fixture.innerHTML = html;
    return fixture;
  }

  function collect(html) {
    mount(html);
    return segmenter.collect(fixture);
  }

  function unitByTag(units, tag) {
    return units.find((unit) => unit.tag === tag);
  }

  test('段落 + 行内加粗被转成标记', () => {
    const result = collect('<p>Hello <strong>world</strong>!</p>');
    assertEqual(result.units.length, 1);
    const unit = result.units[0];
    assertEqual(unit.tag, 'P');
    assertEqual(unit.markedText, 'Hello {{0}}world{{/0}}!');
    assertEqual(unit.tagMap['0'].tag, 'STRONG');
    assertEqual(unit.plainText, 'Hello world!');
  });

  test('嵌套块分别提取，外层不包含内层文本', () => {
    const result = collect('<div>Intro <p>Para</p> tail</div>');
    assertEqual(result.units.length, 2);
    const div = unitByTag(result.units, 'DIV');
    const p = unitByTag(result.units, 'P');
    assert(div && p, 'missing div/p unit');
    assertEqual(div.markedText, 'Intro tail');
    assertEqual(p.markedText, 'Para');
    assertEqual(div.hasNested, true);
    assertEqual(p.hasNested, false);
  });

  test('跳过 pre / 隐藏 / 脚本 / contenteditable', () => {
    const result = collect(`
      <div>
        <pre>const a = 1;</pre>
        <p style="display:none">Hidden display</p>
        <p style="visibility:hidden">Hidden visibility</p>
        <p style="opacity:0">Hidden opacity</p>
        <p>Visible</p>
        <script>var secret = 1;</script>
        <div contenteditable="true"><p>Editable</p></div>
      </div>`);
    assertEqual(result.units.length, 1);
    assertEqual(result.units[0].plainText, 'Visible');
  });

  test('行内 code 与链接保留为标记', () => {
    const result = collect('<p>Run <code>npm install</code> in <a href="https://example.com/docs">docs</a>.</p>');
    assertEqual(result.units.length, 1);
    const unit = result.units[0];
    assert(unit.tagMap['0'], 'missing code tag');
    assertEqual(unit.tagMap['0'].tag, 'CODE');
    assert(unit.tagMap['1'], 'missing anchor tag');
    assertEqual(unit.tagMap['1'].tag, 'A');
    assertEqual(unit.tagMap['1'].href, 'https://example.com/docs');
  });

  test('表格单元格与按钮', () => {
    const table = collect('<table><tbody><tr><td>Cell <b>one</b></td><th>Head</th></tr></tbody></table>');
    assertEqual(table.units.length, 2);
    assert(unitByTag(table.units, 'TD'), 'missing td');
    assert(unitByTag(table.units, 'TH'), 'missing th');

    const button = collect('<div><button>Read <span>more</span></button></div>');
    assertEqual(button.units.length, 1);
    assertEqual(button.units[0].tag, 'BUTTON');
    assertEqual(button.units[0].markedText, 'Read more');
  });

  test('列表与链接标记', () => {
    const result = collect('<ul><li>One</li><li>Two <a href="https://example.com/x">link</a></li></ul>');
    assertEqual(result.units.length, 2);
    const items = result.units.filter((u) => u.tag === 'LI');
    assertEqual(items.length, 2);
    assert(items[1].markedText.includes('{{0}}'), 'expected inline marker');
    assertEqual(items[1].tagMap['0'].href, 'https://example.com/x');
  });

  test('纯数字 / URL / 符号段落被跳过', () => {
    const result = collect('<p>12345</p><p>https://example.com/x</p><p>!!! ???</p><p>Hello</p>');
    assertEqual(result.units.length, 1);
    assertEqual(result.units[0].plainText, 'Hello');
  });

  test('BR 转为换行', () => {
    const result = collect('<p>line1<br>line2</p>');
    assertEqual(result.units.length, 1);
    assertEqual(result.units[0].markedText, 'line1\nline2');
  });

  test('notranslate / translate=no 被跳过', () => {
    const result = collect('<div class="notranslate"><p>No one</p></div><p translate="no">No two</p><p>Yes</p>');
    assertEqual(result.units.length, 1);
    assertEqual(result.units[0].plainText, 'Yes');
  });

  test('渲染有效标记：保留链接与加粗，拒绝危险链接', () => {
    const fragment = renderer.buildFragment('你好 {{0}}世界{{/0}}', {
      0: { tag: 'A', href: 'https://example.com/x' }
    });
    const anchor = fragment.querySelector('a');
    assert(anchor, 'missing anchor');
    assertEqual(anchor.getAttribute('href'), 'https://example.com/x');
    assertEqual(anchor.textContent, '世界');

    const nested = renderer.buildFragment('{{0}}{{1}}Bold link{{/1}}{{/0}}', {
      0: { tag: 'A', href: 'https://example.com/x' },
      1: { tag: 'STRONG' }
    });
    assert(nested.querySelector('a > strong'), 'missing nested strong');
    assertEqual(nested.querySelector('a').getAttribute('href'), 'https://example.com/x');

    const dangerous = renderer.buildFragment('{{0}}click{{/0}}', {
      0: { tag: 'A', href: 'javascript:alert(1)' }
    });
    assertEqual(dangerous.querySelector('a'), null);
    assertEqual(dangerous.textContent, 'click');
  });

  test('模型输出不会变成 HTML（XSS）', () => {
    const fragment = renderer.buildFragment('<img src=x onerror="window.__pwned=1"> hello', {});
    assertEqual(fragment.querySelector('img'), null);
    assert(fragment.textContent.includes('hello'), 'text lost');
    assertEqual(window.__pwned, undefined);

    const script = renderer.buildFragment('{{0}}<script>window.__pwned=2</script>{{/0}}', {
      0: { tag: 'STRONG' }
    });
    assertEqual(script.querySelector('script'), null);
    assertEqual(window.__pwned, undefined);
  });

  test('标记错位降级为纯文本', () => {
    const fragment = renderer.buildFragment('a {{0}} b', { 0: { tag: 'B' } });
    assertEqual(fragment.querySelector('b'), null);
    assert(!fragment.textContent.includes('{{'), 'marker leaked');
    assert(fragment.textContent.includes('a'), 'text lost');
  });

  test('实体解码', () => {
    const fragment = renderer.buildFragment('Tom &amp; Jerry &lt;3', {});
    assertEqual(fragment.textContent, 'Tom & Jerry <3');
  });

  test('createTranslationNode 复制排版样式', () => {
    mount('<h2 id="title" style="font-size: 26px; font-weight: 700; color: rgb(12, 34, 56)">Hello</h2>');
    const owner = document.getElementById('title');
    const node = renderer.createTranslationNode(owner, '你好', {}, { style: 'accent', targetLang: 'zh-CN' });
    assert(node, 'node is null');
    assertEqual(node.tagName, 'SPAN');
    assert(node.classList.contains('dst-translation'));
    assertEqual(node.getAttribute('lang'), 'zh-CN');
    assertEqual(node.textContent, '你好');
    assertEqual(node.style.getPropertyValue('font-size'), '26px');
    assertEqual(node.style.getPropertyValue('color'), 'rgb(12, 34, 56)');
  });

  test('嵌套行内元素渲染', () => {
    const result = collect('<p><a href="https://example.com/x"><strong>Bold link</strong></a></p>');
    const unit = result.units[0];
    assertEqual(unit.markedText, '{{0}}{{1}}Bold link{{/1}}{{/0}}');
    const fragment = renderer.buildFragment(unit.markedText, unit.tagMap);
    assert(fragment.querySelector('a > strong'), 'nested inline lost');
  });

  test('外层 div 不会重复提取内层 section 文本', () => {
    const result = collect('<div>Outer <section>Inner</section></div>');
    assertEqual(result.units.length, 2);
    const div = unitByTag(result.units, 'DIV');
    assertEqual(div.markedText, 'Outer');
  });

  const failed = results.filter((item) => !item.ok);
  const summary = document.getElementById('summary');
  summary.dataset.total = String(results.length);
  summary.dataset.failed = String(failed.length);
  summary.textContent = failed.length
    ? failed.length + ' of ' + results.length + ' DOM tests failed'
    : 'All ' + results.length + ' DOM tests passed';

  if (failed.length) {
    document.getElementById('failures').textContent = failed
      .map((item) => 'FAIL ' + item.name + '\n' + item.message)
      .join('\n\n');
    console.error(summary.textContent);
    for (const item of failed) console.error(item.name, item.message);
  } else {
    console.log(summary.textContent);
  }
})();
