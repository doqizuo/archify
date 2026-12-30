import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectPublicHtml, inspectNativeViewer } from '../archify/explainer/browser-check.mjs';
import { chrome, pool, dir, artifact, formalDocument, pageValue } from './helpers/explainer-browser.mjs';

test('clicking flow nodes opens independent multi-block source notebook with read-only code blocks, snippet extraction, reordering, Markdown export and persistence', { skip: !chrome }, async () => {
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
  doc.meta.id = 'source-drawer-notebook';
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
  const file = artifact('source-drawer-notebook', renderExplainer(doc, { preparedDiagrams, preparedSources, sourceText: JSON.stringify(doc) }));
  const browser = await pool.acquire();

  try {
    await browser.resetPage();
    const measured = await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    assert.deepEqual(measured.consoleErrors, []);

    // 1. Clicking a source-backed flow node opens & pins the right-side drawer with ONLY the read-only source block (no pre-filled AI notes).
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
        blockKinds: [...card.querySelectorAll('[data-nb-block]')].map(el => el.dataset.nbKind),
        lineCount: card.querySelectorAll('[data-source-code-body] .source-code-ln').length,
        sourceCodeText: card.querySelector('pre code').textContent,
        codeBlockHasTextarea: Boolean(card.querySelector('[data-nb-kind="source"] textarea')),
        tabs: [...card.querySelectorAll('.source-nb-tab')].map(t => t.textContent.trim()),
        navPos: card.querySelector('[data-source-nav-pos]').textContent,
        nodeActive: node.classList.contains('is-source-active'),
      };
    })()`);
    assert.equal(opened.hidden, false);
    assert.equal(opened.pinned, 'true');
    assert.equal(opened.modalOpen, false);
    assert.ok(opened.rightEdge >= opened.innerWidth - 20 && opened.leftEdge > opened.innerWidth / 2, `drawer should dock on right side: ${JSON.stringify(opened)}`);
    assert.equal(opened.title, '校验参数');
    assert.deepEqual(opened.blockKinds, ['source']);
    assert.equal(opened.lineCount, 22);
    assert.equal(opened.sourceCodeText, linesA);
    assert.equal(opened.codeBlockHasTextarea, false, 'source code block must remain strictly read-only');
    assert.deepEqual(opened.tabs, ['orders.ts', 'store.ts']);
    assert.equal(opened.navPos, '1 / 2');
    assert.equal(opened.nodeActive, true);

    // 2. Hovering another node while pinned must NOT overwrite the pinned drawer.
    const afterHover = await pageValue(browser, `(() => {
      const saveNode = document.querySelector('#order-flow [data-node-id="save"]');
      saveNode.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      return document.querySelector('.source-card .source-head b').textContent;
    })()`);
    assert.equal(afterHover, '校验参数');

    // 3. Add a note ABOVE the source block, select lines L22-L25 to extract a read-only snippet block,
    //    write a follow-up note below the snippet, and move the snippet ABOVE the full source block.
    const composed = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      // Add note above source block.
      card.querySelector('[data-nb-add-top]').click();
      const topTa = card.querySelector('[data-nb-kind="note"] textarea');
      topTa.value = '先记录整体思路：参数校验在落库前完成。';
      topTa.dispatchEvent(new Event('input', { bubbles: true }));

      // Select lines 22..25 inside the read-only source block (click 22, Shift+click 25).
      card.querySelector('.source-code-ln[data-source-line="22"]').click();
      card.querySelector('.source-code-ln[data-source-line="25"]').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }),
      );
      const selectedRows = card.querySelectorAll('[data-source-code-body] .source-code-row[data-selected="true"]').length;

      // Extract read-only snippet block + trailing note block.
      card.querySelector('[data-source-extract-quote]').click();
      const noteInputs = [...card.querySelectorAll('[data-nb-kind="note"] textarea')];
      const followTa = noteInputs[noteInputs.length - 1];
      followTa.value = '重点拆解 L22–L25 这四步校验。';
      followTa.dispatchEvent(new Event('input', { bubbles: true }));

      // Move the extracted quote block UP so it sits above the full source block.
      card.querySelector('[data-nb-kind="quote"] [data-block-action="move-up"]').click();

      // Collapse the full source block, then click the quote block's range pill to jump & re-expand it.
      card.querySelector('[data-nb-kind="source"] [data-block-action="toggle-collapse"]').click();
      const collapsedBeforeJump = card.querySelector('[data-source-code-body]').classList.contains('is-collapsed');
      card.querySelector('[data-quote-jump="22-25"]').click();
      const collapsedAfterJump = card.querySelector('[data-source-code-body]').classList.contains('is-collapsed');

      const node = document.querySelector('#order-flow [data-node-id="check"]');
      const toggle = document.querySelector('[data-source-notes-toggle]');
      const quoteBlock = card.querySelector('[data-nb-kind="quote"]');
      return {
        selectedRows,
        blockKinds: [...card.querySelectorAll('[data-nb-block]')].map(el => el.dataset.nbKind),
        quoteStart: quoteBlock.dataset.quoteStart,
        quoteEnd: quoteBlock.dataset.quoteEnd,
        quoteText: quoteBlock.querySelector('code').textContent,
        fullSourceUnchanged: card.querySelector('pre code').textContent,
        collapsedBeforeJump,
        collapsedAfterJump,
        nodeMarked: node.classList.contains('has-source-notes'),
        toggleVisible: !toggle.hidden,
        toggleCount: toggle.querySelector('[data-source-note-count]').textContent,
        clearEnabled: !card.querySelector('[data-source-clear]').disabled,
        exportedMd: window.ArchifyExplainer.sourceDrawer.exportMarkdown('srcA'),
      };
    })()`);
    assert.equal(composed.selectedRows, 4);
    assert.deepEqual(composed.blockKinds, ['note', 'quote', 'source', 'note']);
    assert.equal(composed.quoteStart, '22');
    assert.equal(composed.quoteEnd, '25');
    assert.equal(composed.quoteText, [
      'const stepA_3 = validate(3);',
      'const stepA_4 = validate(4);',
      'const stepA_5 = validate(5);',
      'const stepA_6 = validate(6);',
    ].join('\n'));
    assert.equal(composed.fullSourceUnchanged, linesA, 'writing notes and extracting snippets must never modify the source text');
    assert.equal(composed.collapsedBeforeJump, true);
    assert.equal(composed.collapsedAfterJump, false);
    assert.equal(composed.nodeMarked, true);
    assert.equal(composed.toggleVisible, true);
    assert.equal(composed.toggleCount, '1');
    assert.equal(composed.clearEnabled, true);
    assert.ok(composed.exportedMd.includes('先记录整体思路'), 'Markdown export includes top note');
    assert.ok(composed.exportedMd.includes('src/orders.ts:L22–L25'), 'Markdown export includes snippet range');
    assert.ok(composed.exportedMd.includes('const stepA_3 = validate(3);'), 'Markdown export includes snippet lines');
    assert.ok(composed.exportedMd.indexOf('先记录整体思路') < composed.exportedMd.indexOf('src/orders.ts:L22–L25'), 'Markdown export preserves block order');
    assert.ok(composed.exportedMd.indexOf('src/orders.ts:L22–L25') < composed.exportedMd.indexOf('重点拆解'), 'Markdown export preserves trailing note order');

    // 4. Clicking file tab switches to node 2 (store.ts).
    const tabSwitched = await pageValue(browser, `(() => {
      document.querySelector('.source-card .source-nb-tab[data-nb-tab-node="save"]').click();
      return {
        title: document.querySelector('.source-card .source-head b').textContent,
        navPos: document.querySelector('[data-source-nav-pos]').textContent,
        blockKinds: [...document.querySelectorAll('.source-card [data-nb-block]')].map(el => el.dataset.nbKind),
      };
    })()`);
    assert.equal(tabSwitched.title, '写入落库');
    assert.equal(tabSwitched.navPos, '2 / 2');
    assert.deepEqual(tabSwitched.blockKinds, ['source']);

    // 5. Reloading preserves independent multi-block notebooks via localStorage without altering frozen source.
    await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    const reloaded = await pageValue(browser, `(() => {
      const notes = window.ArchifyExplainer.sourceDrawer.getNotes();
      return {
        blockKinds: notes.srcA?.blocks?.map(b => b.kind),
        topNoteText: notes.srcA?.blocks?.[0]?.text,
        quoteRange: notes.srcA?.blocks?.[1] ? [notes.srcA.blocks[1].startLine, notes.srcA.blocks[1].endLine] : null,
        toggleVisible: !document.querySelector('[data-source-notes-toggle]').hidden,
        checkMarked: document.querySelector('#order-flow [data-node-id="check"]').classList.contains('has-source-notes'),
      };
    })()`);
    assert.deepEqual(reloaded.blockKinds, ['note', 'quote', 'source', 'note']);
    assert.equal(reloaded.topNoteText, '先记录整体思路：参数校验在落库前完成。');
    assert.deepEqual(reloaded.quoteRange, [22, 25]);
    assert.equal(reloaded.toggleVisible, true);
    assert.equal(reloaded.checkMarked, true);

    // 6. Clear notes resets only the independent notebook while keeping original source untouched.
    const afterClear = await pageValue(browser, `(() => {
      document.querySelector('#order-flow [data-node-id="check"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      document.querySelector('.source-card [data-source-clear]').click();
      return {
        noteKeys: Object.keys(window.ArchifyExplainer.sourceDrawer.getNotes()),
        blockKinds: [...document.querySelectorAll('.source-card [data-nb-block]')].map(el => el.dataset.nbKind),
        sourceText: document.querySelector('.source-card pre code').textContent,
        toggleHidden: document.querySelector('[data-source-notes-toggle]').hidden,
      };
    })()`);
    assert.deepEqual(afterClear.noteKeys, []);
    assert.deepEqual(afterClear.blockKinds, ['source']);
    assert.equal(afterClear.sourceText, linesA);
    assert.equal(afterClear.toggleHidden, true);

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

test('read-only source block keeps line numbers aligned with code rows at bottom scroll and preserves horizontal overflow contract', { skip: !chrome }, async () => {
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

    const result = await pageValue(browser, `(() => {
      document.querySelector('#align-flow [data-node-id="step1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const card = document.querySelector('.source-card');
      const body = card.querySelector('[data-source-code-body]');
      const pre = card.querySelector('pre.source-code-pre');
      body.scrollTop = body.scrollHeight;

      const ln358 = body.querySelector('.source-code-ln[data-source-line="358"]');
      const row358 = body.querySelector('.source-code-row[data-source-line="358"]');
      const lnRect = ln358.getBoundingClientRect();
      const rowRect = row358.getBoundingClientRect();

      // Add a multi-line Chinese note below the source block and verify auto-resize (no hidden overflow)
      // and that the full source code block preserves its bottom scroll position.
      const scrollBeforeAdd = body.scrollTop;
      card.querySelector('[data-nb-add-bottom]').click();
      const ta = card.querySelector('[data-nb-kind="note"] textarea');
      ta.value = '第一行中文笔记\\n第二行：确认第 358 行逻辑\\n第三行：完全不改动源码';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      const liveBody = card.querySelector('[data-source-code-body]');
      const livePre = card.querySelector('pre.source-code-pre');

      return {
        preOverflowsHorizontally: livePre.scrollWidth > livePre.clientWidth,
        scrollPreserved: liveBody.scrollTop === scrollBeforeAdd && scrollBeforeAdd > 0,
        verticalDelta: Math.abs(lnRect.top - rowRect.top),
        row358Text: row358.textContent,
        noteHeightFitsContent: ta.clientHeight >= ta.scrollHeight - 2,
      };
    })()`);

    assert.equal(result.preOverflowsHorizontally, true);
    assert.equal(result.scrollPreserved, true, 'adding a note block must keep the read-only source block scrolled at the same line');
    assert.ok(result.verticalDelta <= 1, `gutter line 358 and code row 358 must align: ${JSON.stringify(result)}`);
    assert.equal(result.row358Text, '  将');
    assert.equal(result.noteHeightFitsContent, true, 'note textarea should auto-grow to fit multi-line Chinese input');
  } finally {
    await browser.close();
  }
});
