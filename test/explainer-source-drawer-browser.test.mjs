import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectPublicHtml, inspectNativeViewer } from '../archify/explainer/browser-check.mjs';
import { chrome, pool, dir, artifact, formalDocument, pageValue } from './helpers/explainer-browser.mjs';

test('clicking flow nodes opens VS Code-style right-side editable source drawer with comment toggle, diff, reset and persistence', { skip: !chrome }, async () => {
  const { renderExplainer } = await import('../archify/explainer/render.mjs');
  const { compileExplainerDiagram, prepareExplainerDiagrams } = await import('../archify/explainer/diagrams.mjs');

  const linesA = Array.from({ length: 22 }, (_, i) => `const stepA_${i + 1} = validate(${i + 1});`).join('\n');
  const linesB = Array.from({ length: 8 }, (_, i) => `await store.insert(row_${i + 1});`).join('\n');
  const preparedSources = {
    sources: {
      srcA: { id: 'srcA', title: 'Validate input', path: 'src/orders.ts', lines: [20, 41], revision: '1234567890abcdef1234567890abcdef12345678', url: 'https://github.com/example/shop/blob/12345678/src/orders.ts#L20-L41', text: linesA },
      srcB: { id: 'srcB', title: 'Write database', path: 'src/store.ts', lines: [10, 17], revision: '1234567890abcdef1234567890abcdef12345678', url: 'https://github.com/example/shop/blob/12345678/src/store.ts#L10-L17', text: linesB },
    },
  };
  const doc = formalDocument();
  doc.meta.id = 'source-drawer-ide';
  doc.meta.locale = 'zh-CN';
  doc.sources = [
    { id: 'srcA', title: 'Validate input', path: 'src/orders.ts', lines: [20, 41] },
    { id: 'srcB', title: 'Write database', path: 'src/store.ts', lines: [10, 17] },
  ];
  doc.panels = [{
    id: 'flow-panel',
    title: '下单流程是如何执行的？',
    blocks: [{
      id: 'order-flow',
      type: 'diagram',
      diagramType: 'workflow',
      spec: compileExplainerDiagram('workflow', [
        'recv | 接收请求 | external',
        'check | 校验参数 | backend',
        'save | 写入落库 | database',
        'recv > check',
        'check > save | 通过 | emphasis',
      ], { id: 'order-flow', title: '下单主流程', locale: 'zh-CN' }),
      nodeSources: { check: 'srcA', save: 'srcB' },
    }],
  }];

  const preparedDiagrams = await prepareExplainerDiagrams(doc, { baseDir: dir, quality: 'showcase' });
  const file = artifact('source-drawer-ide', renderExplainer(doc, { preparedDiagrams, preparedSources, sourceText: JSON.stringify(doc) }));
  const browser = await pool.acquire();

  try {
    await browser.resetPage();
    const measured = await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    assert.deepEqual(measured.consoleErrors, []);

    // 1. Clicking a source-backed flow node opens & pins the right-side IDE drawer with full 22 lines & file tabs.
    const opened = await pageValue(browser, `(() => {
      const node = document.querySelector('#order-flow [data-node-id="check"]');
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const card = document.querySelector('.source-card');
      const box = card.getBoundingClientRect();
      return {
        hidden: card.hidden,
        pinned: card.dataset.pinned,
        modalOpen: document.querySelector('#diagram-dialog').open,
        rightEdge: box.right,
        leftEdge: box.left,
        innerWidth,
        title: card.querySelector('.source-head b').textContent,
        gutterCount: card.querySelectorAll('.source-ide-gutter-line').length,
        hasLine22: card.querySelector('pre code').textContent.includes('stepA_22'),
        tabs: [...card.querySelectorAll('.source-ide-tab')].map(t => t.textContent.trim()),
        navPos: card.querySelector('[data-source-nav-pos]').textContent,
        nodeActive: node.classList.contains('is-source-active'),
      };
    })()`);
    assert.equal(opened.hidden, false);
    assert.equal(opened.pinned, 'true');
    assert.equal(opened.modalOpen, false);
    assert.ok(opened.rightEdge >= opened.innerWidth - 20 && opened.leftEdge > opened.innerWidth / 2, `drawer should dock on right side: ${JSON.stringify(opened)}`);
    assert.equal(opened.title, '校验参数');
    assert.equal(opened.gutterCount, 22);
    assert.equal(opened.hasLine22, true);
    assert.deepEqual(opened.tabs, ['orders.ts', 'store.ts']);
    assert.equal(opened.navPos, '1 / 2');
    assert.equal(opened.nodeActive, true);

    // 2. Hovering another node while pinned must NOT overwrite the pinned IDE drawer.
    const afterHover = await pageValue(browser, `(() => {
      const saveNode = document.querySelector('#order-flow [data-node-id="save"]');
      saveNode.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      return document.querySelector('.source-card .source-head b').textContent;
    })()`);
    assert.equal(afterHover, '校验参数');

    // 3. Direct editing + Ctrl+/ line comment updates highlighted code, gutter line count, diff view & node marker.
    const edited = await pageValue(browser, `(() => {
      const ta = document.querySelector('.source-card [data-source-ide-textarea]');
      ta.focus();
      ta.setSelectionRange(0, 0);
      ta.setRangeText('// 校验订单幂等键\\n', 0, 0, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      // Also toggle comment on line 2 using Ctrl+/
      const line2Start = ta.value.indexOf('const stepA_1');
      ta.setSelectionRange(line2Start + 2, line2Start + 2);
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true }));
      const node = document.querySelector('#order-flow [data-node-id="check"]');
      const toggle = document.querySelector('[data-source-edits-toggle]');
      document.querySelector('.source-card [data-source-diff]').click();
      const diffAdded = document.querySelectorAll('.source-card .source-diff-row[data-kind="add"]').length;
      document.querySelector('.source-card [data-source-diff]').click();
      return {
        gutterCount: document.querySelectorAll('.source-card .source-ide-gutter-line').length,
        hasCommentToken: Boolean(document.querySelector('.source-card .source-tok-cmt')),
        line2Commented: ta.value.split('\\n')[1].startsWith('// const stepA_1'),
        nodeMarked: node.classList.contains('has-source-edits'),
        toggleVisible: !toggle.hidden,
        toggleCount: toggle.querySelector('[data-source-edit-count]').textContent,
        resetEnabled: !document.querySelector('.source-card [data-source-reset]').disabled,
        diffAdded,
      };
    })()`);
    assert.equal(edited.gutterCount, 23);
    assert.equal(edited.hasCommentToken, true);
    assert.equal(edited.line2Commented, true);
    assert.equal(edited.nodeMarked, true);
    assert.equal(edited.toggleVisible, true);
    assert.equal(edited.toggleCount, '1');
    assert.equal(edited.resetEnabled, true);
    assert.equal(edited.diffAdded, 2);

    // 4. Clicking file tab switches to node 2 (store.ts), edits persist across reload, and Reset restores original code.
    const tabSwitched = await pageValue(browser, `(() => {
      document.querySelector('.source-card .source-ide-tab[data-ide-tab-node="save"]').click();
      return {
        title: document.querySelector('.source-card .source-head b').textContent,
        navPos: document.querySelector('[data-source-nav-pos]').textContent,
      };
    })()`);
    assert.equal(tabSwitched.title, '写入落库');
    assert.equal(tabSwitched.navPos, '2 / 2');

    // 5. Reloading preserves saved source edits via localStorage.
    await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    const reloaded = await pageValue(browser, `(() => {
      const edits = window.ArchifyExplainer.sourceDrawer.getEdits();
      return {
        hasSrcA: Boolean(edits.srcA && edits.srcA.includes('校验订单幂等键')),
        toggleVisible: !document.querySelector('[data-source-edits-toggle]').hidden,
        checkMarked: document.querySelector('#order-flow [data-node-id="check"]').classList.contains('has-source-edits'),
      };
    })()`);
    assert.equal(reloaded.hasSrcA, true);
    assert.equal(reloaded.toggleVisible, true);
    assert.equal(reloaded.checkMarked, true);

    // 6. Reset button restores original committed Git source.
    const afterReset = await pageValue(browser, `(() => {
      document.querySelector('#order-flow [data-node-id="check"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      document.querySelector('.source-card [data-source-reset]').click();
      return {
        editKeys: Object.keys(window.ArchifyExplainer.sourceDrawer.getEdits()),
        gutterCount: document.querySelectorAll('.source-card .source-ide-gutter-line').length,
        toggleHidden: document.querySelector('[data-source-edits-toggle]').hidden,
      };
    })()`);
    assert.deepEqual(afterReset.editKeys, []);
    assert.equal(afterReset.gutterCount, 22);
    assert.equal(afterReset.toggleHidden, true);

    // 7. Drawer footer button still opens the full interactive Viewer focused on the active node.
    await pageValue(browser, `document.querySelector('.source-card [data-source-open-viewer]').click()`);
    let focused;
    for (let attempt = 0; attempt < 40; attempt++) {
      focused = await inspectNativeViewer(browser);
      if (focused.available && focused.nodes.includes('check')) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.deepEqual(focused.nodes, ['check']);
  } finally {
    await browser.close();
  }
});

test('source drawer keeps caret line, highlighted text and gutter aligned at bottom/right scroll, trailing newline and IME composition', { skip: !chrome }, async () => {
  const { renderExplainer } = await import('../archify/explainer/render.mjs');
  const { compileExplainerDiagram, prepareExplainerDiagrams } = await import('../archify/explainer/diagrams.mjs');

  const lines = Array.from({ length: 357 }, (_, i) => (
    i === 9
      ? `const wideLine_${i + 1} = "${'overflow-segment-'.repeat(12)}";`
      : `const line_${i + 1} = processOrder(${i + 1});`
  ));
  lines.push('  将');
  const preparedSources = {
    sources: {
      srcLong: {
        id: 'srcLong',
        title: 'Long source file',
        path: 'src/long.ts',
        lines: [1, 358],
        revision: '1234567890abcdef1234567890abcdef12345678',
        text: lines.join('\n'),
      },
    },
  };
  const doc = formalDocument();
  doc.meta.id = 'source-drawer-alignment';
  doc.meta.locale = 'zh-CN';
  doc.sources = [{ id: 'srcLong', title: 'Long source file', path: 'src/long.ts', lines: [1, 358] }];
  doc.panels = [{
    id: 'flow-panel',
    title: '长文件对齐测试',
    blocks: [{
      id: 'align-flow',
      type: 'diagram',
      diagramType: 'workflow',
      spec: compileExplainerDiagram('workflow', [
        'step1 | 入口 | backend',
        'step2 | 结束 | database',
        'step1 > step2',
      ], { id: 'align-flow', title: '对齐流程', locale: 'zh-CN' }),
      nodeSources: { step1: 'srcLong' },
    }],
  }];

  const preparedDiagrams = await prepareExplainerDiagrams(doc, { baseDir: dir, quality: 'showcase' });
  const file = artifact('source-drawer-alignment', renderExplainer(doc, { preparedDiagrams, preparedSources, sourceText: JSON.stringify(doc) }));
  const browser = await pool.acquire();

  try {
    await browser.resetPage();
    const measured = await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    assert.deepEqual(measured.consoleErrors, []);

    const alignment = await pageValue(browser, `(() => {
      // Simulate classic 15px horizontal & vertical scrollbar tracks inside --hide-scrollbars headless Chrome
      // so textarea.clientHeight/clientWidth are 15px smaller than the stage, reproducing scrollbar clamping.
      const style = document.createElement('style');
      style.textContent = '.source-ide-textarea{border-right:15px solid transparent!important;border-bottom:15px solid transparent!important}';
      document.head.appendChild(style);

      document.querySelector('#align-flow [data-node-id="step1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const ta = document.querySelector('.source-card [data-source-ide-textarea]');
      const pre = document.querySelector('.source-card pre.source-ide-highlight');
      const codeEl = pre.firstElementChild;
      const gutter = document.querySelector('.source-card [data-source-ide-gutter]');
      const activeLine = document.querySelector('.source-card [data-source-ide-active-line]');
      const stageRect = document.querySelector('.source-card .source-ide-stage').getBoundingClientRect();

      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.scrollTop = ta.scrollHeight;
      ta.scrollLeft = 0;
      ta.dispatchEvent(new Event('scroll'));

      const gutterLines = gutter.querySelectorAll('.source-ide-gutter-line');
      const lastGutter = gutterLines[gutterLines.length - 1];
      const lastGutterRect = lastGutter.getBoundingClientRect();
      const activeLineRect = activeLine.getBoundingClientRect();

      const walker = document.createTreeWalker(codeEl, NodeFilter.SHOW_TEXT);
      let lastText = null;
      while (walker.nextNode()) lastText = walker.currentNode;
      const idx = lastText.nodeValue.lastIndexOf('将');
      const range = document.createRange();
      range.setStart(lastText, idx);
      range.setEnd(lastText, idx + 1);
      const charRect = range.getBoundingClientRect();

      // Horizontal scroll alignment at far right of wide line 10.
      ta.scrollTop = 0;
      ta.scrollLeft = ta.scrollWidth;
      ta.dispatchEvent(new Event('scroll'));
      const hDelta = (stageRect.left - codeEl.getBoundingClientRect().left) - ta.scrollLeft;

      // Trailing newline must not add a phantom extra line to the highlight layer.
      ta.value = ta.value + '\\n';
      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.scrollTop = ta.scrollHeight;
      ta.scrollLeft = 0;
      ta.dispatchEvent(new Event('scroll'));
      const afterNlGutterLines = gutter.querySelectorAll('.source-ide-gutter-line');
      const afterNlGutterRect = afterNlGutterLines[afterNlGutterLines.length - 1].getBoundingClientRect();
      const afterNlActiveRect = activeLine.getBoundingClientRect();
      const afterNlHeightDelta = codeEl.getBoundingClientRect().height - ta.scrollHeight;

      // IME Enter during composition on an indented line must not be intercepted for auto-indent.
      const beforeImeVal = ta.value + '  abc';
      ta.value = beforeImeVal;
      ta.setSelectionRange(ta.value.length, ta.value.length);
      const imeEvent = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
      ta.dispatchEvent(imeEvent);

      return {
        scrollbarInsetH: ta.offsetHeight - ta.clientHeight,
        scrollbarInsetV: ta.offsetWidth - ta.clientWidth,
        lastLineNum: lastGutter.textContent,
        lastLineActive: lastGutter.dataset.active,
        gutterDelta: Math.abs(lastGutterRect.top - activeLineRect.top),
        charInsideActiveLine: charRect.top >= activeLineRect.top - 1 && charRect.bottom <= activeLineRect.bottom + 1,
        hDelta: Math.abs(hDelta),
        afterNlGutterDelta: Math.abs(afterNlGutterRect.top - afterNlActiveRect.top),
        afterNlHeightDelta: Math.abs(afterNlHeightDelta),
        imePrevented: imeEvent.defaultPrevented,
        imeValueUnchanged: ta.value === beforeImeVal,
      };
    })()`);

    assert.equal(alignment.scrollbarInsetH, 15);
    assert.equal(alignment.scrollbarInsetV, 15);
    assert.equal(alignment.lastLineNum, '358');
    assert.equal(alignment.lastLineActive, 'true');
    assert.ok(alignment.gutterDelta <= 1, `gutter and active line should align vertically: ${JSON.stringify(alignment)}`);
    assert.equal(alignment.charInsideActiveLine, true, `rendered glyph should sit inside the active line band: ${JSON.stringify(alignment)}`);
    assert.ok(alignment.hDelta <= 1, `horizontal scroll should stay aligned at far right: ${JSON.stringify(alignment)}`);
    assert.ok(alignment.afterNlGutterDelta <= 1, `trailing newline gutter should align with active line: ${JSON.stringify(alignment)}`);
    assert.ok(alignment.afterNlHeightDelta <= 1, `trailing newline should not add phantom height: ${JSON.stringify(alignment)}`);
    assert.equal(alignment.imePrevented, false, 'IME composition Enter must not be intercepted');
    assert.equal(alignment.imeValueUnchanged, true, 'IME composition Enter must not inject indent text');
  } finally {
    await browser.close();
  }
});

