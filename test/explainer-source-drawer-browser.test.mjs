import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectPublicHtml, inspectNativeViewer } from '../archify/explainer/browser-check.mjs';
import { chrome, pool, dir, artifact, formalDocument, pageValue } from './helpers/explainer-browser.mjs';

function buildOrderFlowDoc() {
  return {
    linesA: Array.from({ length: 22 }, (_, i) => `const stepA_${i + 1} = validate(${i + 1});`).join('\n'),
    linesB: Array.from({ length: 8 }, (_, i) => `await store.insert(row_${i + 1});`).join('\n'),
  };
}

async function renderOrderFlowPage(id) {
  const { renderExplainer } = await import('../archify/explainer/render.mjs');
  const { compileExplainerDiagram, prepareExplainerDiagrams } = await import('../archify/explainer/diagrams.mjs');
  const { linesA, linesB } = buildOrderFlowDoc();
  const preparedSources = {
    sources: {
      srcA: { id: 'srcA', title: 'Validate input', path: 'src/orders.ts', lines: [20, 41], revision: '1234567890abcdef1234567890abcdef12345678', url: 'https://github.com/example/shop/blob/12345678/src/orders.ts#L20-L41', text: linesA },
      srcB: { id: 'srcB', title: 'Write database', path: 'src/store.ts', lines: [10, 17], revision: '1234567890abcdef1234567890abcdef12345678', url: 'https://github.com/example/shop/blob/12345678/src/store.ts#L10-L17', text: linesB },
    },
  };
  const doc = formalDocument();
  doc.meta.id = id;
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
  const file = artifact(id, renderExplainer(doc, { preparedDiagrams, preparedSources, sourceText: JSON.stringify(doc) }));
  return { file, linesA, linesB };
}

test('click-only trigger, Obsidian Live Preview Markdown editor, editable source, drag/resize, reset original code, modes and persistence', { skip: !chrome }, async () => {
  const { file, linesA } = await renderOrderFlowPage('source-md-e2e-main');
  const browser = await pool.acquire();

  try {
    await browser.resetPage();
    const measured = await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    assert.deepEqual(measured.consoleErrors, []);

    // 1. Mouse hover MUST NOT pop up the editor; clicking opens it in Live Preview with initial code block & frameless interior.
    const hoverAndOpen = await pageValue(browser, `(() => {
      const node = document.querySelector('#order-flow [data-node-id="check"]');
      const card = document.querySelector('.source-card');
      node.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const hiddenAfterHover = card.hidden;

      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const stage = card.querySelector('[data-source-md-stage]');
      const lineNums = [...card.querySelectorAll('.source-md-ln')].map(el => el.textContent);
      return {
        hiddenAfterHover,
        hiddenAfterClick: card.hidden,
        modalOpen: document.querySelector('#diagram-dialog').open,
        mode: stage.dataset.mode,
        title: card.querySelector('.source-head b').textContent,
        where: card.querySelector('.source-where').textContent,
        codeText: card.querySelector('pre code').textContent,
        firstLineNum: lineNums[0],
        lastLineNum: lineNums[lineNums.length - 1],
        lineCount: lineNums.length,
        hasKwToken: Boolean(card.querySelector('.source-tok-kw')),
        hasLegacyBox: Boolean(card.querySelector('.source-nb-block,.source-nb-slot,.source-nb-tab-dot')),
        tabs: [...card.querySelectorAll('.source-md-tab')].map(t => t.textContent.trim()),
        navPos: card.querySelector('[data-source-nav-pos]').textContent,
        resetCodeDisabled: card.querySelector('[data-md-reset-code]').disabled,
      };
    })()`);

    assert.equal(hoverAndOpen.hiddenAfterHover, true, 'mouse hover must NOT open the editor');
    assert.equal(hoverAndOpen.hiddenAfterClick, false, 'clicking a source node opens the editor');
    assert.equal(hoverAndOpen.modalOpen, false);
    assert.equal(hoverAndOpen.mode, 'live');
    assert.equal(hoverAndOpen.title, '校验参数');
    assert.equal(hoverAndOpen.where, 'src/orders.ts:20–41');
    assert.equal(hoverAndOpen.codeText, linesA);
    assert.equal(hoverAndOpen.firstLineNum, '20');
    assert.equal(hoverAndOpen.lastLineNum, '41');
    assert.equal(hoverAndOpen.lineCount, 22);
    assert.equal(hoverAndOpen.hasKwToken, true);
    assert.equal(hoverAndOpen.hasLegacyBox, false, 'must not render legacy boxed notebook cards or dots');
    assert.deepEqual(hoverAndOpen.tabs, ['orders.ts', 'store.ts']);
    assert.equal(hoverAndOpen.navPos, '1 / 2');
    assert.equal(hoverAndOpen.resetCodeDisabled, true);

    // 2. Hovering another node while open does NOT overwrite current node.
    const afterHoverOther = await pageValue(browser, `(() => {
      const saveNode = document.querySelector('#order-flow [data-node-id="save"]');
      saveNode.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      return document.querySelector('.source-card .source-head b').textContent;
    })()`);
    assert.equal(afterHoverOther, '校验参数');

    // 3. Window is draggable (via topbar), resizable (via edge/corner handles), and supports maximize/restore.
    const dragResize = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      const topbar = card.querySelector('[data-source-drag-handle]');
      const seHandle = card.querySelector('[data-source-resize="se"]');
      const before = card.getBoundingClientRect();

      // Drag left by 160px, down by 40px
      const startX = before.left + before.width / 2;
      const startY = before.top + 14;
      topbar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: startX, clientY: startY }));
      topbar.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 1, clientX: startX - 160, clientY: startY + 40 }));
      topbar.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: startX - 160, clientY: startY + 40 }));
      const afterDrag = card.getBoundingClientRect();

      // Resize bottom-right by +90w, +50h
      const rStartX = afterDrag.right - 4;
      const rStartY = afterDrag.bottom - 4;
      seHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2, clientX: rStartX, clientY: rStartY }));
      seHandle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 2, clientX: rStartX + 90, clientY: rStartY + 50 }));
      seHandle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 2, clientX: rStartX + 90, clientY: rStartY + 50 }));
      const afterResize = card.getBoundingClientRect();

      // Maximize & restore
      const maxBtn = card.querySelector('[data-source-maximize]');
      maxBtn.click();
      const maximizedRect = card.getBoundingClientRect();
      const maximizedFlag = card.dataset.maximized;
      maxBtn.click();
      const restoredRect = card.getBoundingClientRect();

      return {
        movedLeft: Math.round(before.left - afterDrag.left),
        movedDown: Math.round(afterDrag.top - before.top),
        grewWidth: Math.round(afterResize.width - afterDrag.width),
        grewHeight: Math.round(afterResize.height - afterDrag.height),
        maximizedFlag,
        maxWidth: Math.round(maximizedRect.width),
        restoredWidthMatches: Math.abs(restoredRect.width - afterResize.width) <= 2,
      };
    })()`);
    assert.ok(dragResize.movedLeft >= 140, `dragging topbar should move window left: ${JSON.stringify(dragResize)}`);
    assert.ok(dragResize.movedDown >= 30, `dragging topbar should move window down: ${JSON.stringify(dragResize)}`);
    assert.ok(dragResize.grewWidth >= 70, `dragging SE handle should widen window: ${JSON.stringify(dragResize)}`);
    assert.ok(dragResize.grewHeight >= 20, `dragging SE handle should heighten window: ${JSON.stringify(dragResize)}`);
    assert.equal(dragResize.maximizedFlag, 'true');
    assert.ok(dragResize.maxWidth >= 1400);
    assert.equal(dragResize.restoredWidthMatches, true);

    // 4. Toggle line numbers off and back on.
    const lineNumToggle = await pageValue(browser, `(() => {
      const btn = document.querySelector('.source-card [data-md-line-numbers]');
      const stage = document.querySelector('.source-card [data-source-md-stage]');
      btn.click();
      const offDisplay = getComputedStyle(document.querySelector('.source-card .source-md-gutter')).display;
      const offState = stage.dataset.showLines;
      btn.click();
      const onDisplay = getComputedStyle(document.querySelector('.source-card .source-md-gutter')).display;
      return { offDisplay, offState, onDisplay };
    })()`);
    assert.equal(lineNumToggle.offState, 'false');
    assert.equal(lineNumToggle.offDisplay, 'none');
    assert.notEqual(lineNumToggle.onDisplay, 'none');

    // 5. Obsidian Live Preview: click code block -> edit Agent's code in-place -> Escape exits edit -> syntax highlighted!
    const editedCode = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      const codeBlock = card.querySelector('.source-md-block[data-md-kind="code"]');
      codeBlock.click();
      const ta = card.querySelector('.source-md-active-ta[data-md-active-kind="code"]');
      if (!ta) return { openedTa: false };
      ta.value = ta.value.replace('validate(1)', 'validateFixed(1) // 人工修正');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      // First Escape exits active block editing back to rendered view WITHOUT closing window.
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return {
        openedTa: true,
        windowStillOpen: !card.hidden,
        activeTaGone: !card.querySelector('.source-md-active-ta'),
        updatedCode: card.querySelector('pre code').textContent.includes('validateFixed(1) // 人工修正'),
        hasCommentToken: Boolean(card.querySelector('.source-tok-cmt')),
        resetCodeEnabled: !card.querySelector('[data-md-reset-code]').disabled,
        tabHasDot: Boolean(card.querySelector('.source-nb-tab-dot, .source-md-tab-dot')),
        tabHasDocIcon: Boolean(card.querySelector('.source-md-tab-icon')),
      };
    })()`);
    assert.equal(editedCode.openedTa, true);
    assert.equal(editedCode.windowStillOpen, true, 'first Escape should exit block edit without closing window');
    assert.equal(editedCode.activeTaGone, true);
    assert.equal(editedCode.updatedCode, true);
    assert.equal(editedCode.hasCommentToken, true);
    assert.equal(editedCode.resetCodeEnabled, true);
    assert.equal(editedCode.tabHasDot, false, 'saved edits must NOT use a circular dot');
    assert.equal(editedCode.tabHasDocIcon, true, 'saved edits show a subtle document icon instead of a dot');

    // 6. Click trailing area below code -> test Enter auto-continue list, Tab indent, Ctrl+B bold, full Markdown syntax & clickable task checkbox!
    const fullMd = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      card.querySelector('[data-md-live-tail]').click();
      const ta = card.querySelector('.source-md-active-ta');

      // Exercise Enter auto-continue list + Tab indent + Ctrl+B bold
      ta.value = '- 列表项一';
      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const afterAutoList = ta.value;

      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      const afterTab = ta.value;

      // Replace with full core Markdown document notes below the code block
      const notesMd = [
        '## 校验说明',
        '',
        '这是 **加粗**、*斜体*、~~删除~~、\`validateFixed\` 和 [官方文档](https://example.com/docs)。',
        '',
        '> 注意幂等键校验必须在落库前完成。',
        '',
        '- [ ] 核对上游重试策略',
        '- [x] 确认参数必填',
        '',
        '1. 接收请求',
        '2. 校验参数',
        '',
        '| 字段 | 要求 |',
        '| --- | :---: |',
        '| orderId | 非空 |',
        '',
        '---',
      ].join('\\n');
      ta.value = notesMd;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      // Trigger Ctrl+S save notification
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
      const toastAfterSave = document.getElementById('toast').textContent;
      ta.blur();

      // Directly toggle unchecked task checkbox in Live Preview (without entering raw edit mode)
      const firstCb = card.querySelector('.source-md-task input[type="checkbox"]');
      const beforeChecked = firstCb.checked;
      firstCb.click();
      const afterChecked = card.querySelector('.source-md-task input[type="checkbox"]').checked;

      return {
        afterAutoList,
        afterTab,
        toastAfterSave,
        h2: card.querySelector('.source-md-h2')?.textContent,
        strong: card.querySelector('strong')?.textContent,
        em: card.querySelector('em')?.textContent,
        del: card.querySelector('del')?.textContent,
        inlineCode: card.querySelector('.source-md-inline-code')?.textContent,
        linkHref: card.querySelector('.source-md-link')?.getAttribute('href'),
        quote: card.querySelector('.source-md-quote')?.textContent.trim(),
        olItems: card.querySelectorAll('ol.source-md-list li').length,
        tableHeaders: [...card.querySelectorAll('.source-md-table th')].map(el => el.textContent),
        tableCells: [...card.querySelectorAll('.source-md-table td')].map(el => el.textContent),
        hasHr: Boolean(card.querySelector('.source-md-hr')),
        beforeChecked,
        afterChecked,
        mdUpdatedTask: window.ArchifyExplainer.sourceDrawer.getMarkdown('srcA').includes('- [x] 核对上游重试策略'),
        mastheadVisible: !document.querySelector('[data-source-notes-toggle]').hidden,
        mastheadCount: document.querySelector('[data-source-note-count]').textContent,
      };
    })()`);

    assert.equal(fullMd.afterAutoList, '- 列表项一\n- ');
    assert.equal(fullMd.afterTab, '- 列表项一\n-   ');
    assert.ok(fullMd.toastAfterSave.includes('保存'));
    assert.equal(fullMd.h2, '校验说明');
    assert.equal(fullMd.strong, '加粗');
    assert.equal(fullMd.em, '斜体');
    assert.equal(fullMd.del, '删除');
    assert.equal(fullMd.inlineCode, 'validateFixed');
    assert.equal(fullMd.linkHref, 'https://example.com/docs');
    assert.ok(fullMd.quote.includes('幂等键校验'));
    assert.equal(fullMd.olItems, 2);
    assert.deepEqual(fullMd.tableHeaders, ['字段', '要求']);
    assert.deepEqual(fullMd.tableCells, ['orderId', '非空']);
    assert.equal(fullMd.hasHr, true);
    assert.equal(fullMd.beforeChecked, false);
    assert.equal(fullMd.afterChecked, true);
    assert.equal(fullMd.mdUpdatedTask, true);
    assert.equal(fullMd.mastheadVisible, true);
    assert.equal(fullMd.mastheadCount, '1');

    // 7. Mode switching: Source, Split (live preview updates), Reading (checkbox toggle without edit), Insert Code Block, Ctrl+E.
    const modesTest = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      const stage = card.querySelector('[data-source-md-stage]');

      // Switch to Source
      card.querySelector('[data-md-mode="source"]').click();
      const sourceMode = stage.dataset.mode;
      const sourceVal = card.querySelector('[data-source-md-source]').value;

      // Switch to Split and append a note; verify live preview reflects it immediately
      card.querySelector('[data-md-mode="split"]').click();
      const ta = card.querySelector('[data-source-md-source]');
      ta.value += '\\n\\n### 分屏补充';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      const splitH3 = card.querySelector('[data-source-md-preview] .source-md-h3')?.textContent;

      // Switch to Reading; clicking prose must NOT create textarea, clicking checkbox still toggles
      card.querySelector('[data-md-mode="reading"]').click();
      card.querySelector('[data-source-md-preview] .source-md-h2').click();
      const readingHasActiveTa = Boolean(card.querySelector('.source-md-active-ta'));
      const readingCb = card.querySelector('[data-source-md-preview] input[type="checkbox"]');
      readingCb.click();
      const readingTaskUnchecked = window.ArchifyExplainer.sourceDrawer.getMarkdown('srcA').includes('- [ ] 核对上游重试策略');

      // Switch back to Live via button and test Insert Code Block
      card.querySelector('[data-md-mode="live"]').click();
      card.querySelector('[data-md-insert-code]').click();
      const activeCodeTa = card.querySelector('.source-md-active-ta');
      const insertedFence = Boolean(activeCodeTa && activeCodeTa.value.startsWith('\`\`\`'));
      if (activeCodeTa) {
        activeCodeTa.value = '\`\`\`bash\\necho ok\\n\`\`\`';
        activeCodeTa.dispatchEvent(new Event('input', { bubbles: true }));
        activeCodeTa.blur();
      }
      const codeBlockCount = card.querySelectorAll('.source-md-block[data-md-kind="code"]').length;

      // Verify Ctrl+E toggles cleanly from live -> source -> live (single press each, no double-trigger)
      card.querySelector('.source-md-block[data-md-kind="heading"]').click();
      const headingTa = card.querySelector('.source-md-active-ta');
      // One-click switch directly from active heading block to code block without double-clicking
      const codeBlockTarget = card.querySelector('.source-md-block[data-md-kind="code"]');
      codeBlockTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      headingTa.blur();
      codeBlockTarget.click();
      const switchedToCodeTa = card.querySelector('.source-md-active-ta')?.dataset.mdActiveKind === 'code';

      const activeForCtrlE = card.querySelector('.source-md-active-ta');
      activeForCtrlE.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true, cancelable: true }));
      const modeAfterCtrlE1 = stage.dataset.mode;
      const srcTaForCtrlE = card.querySelector('[data-source-md-source]');
      srcTaForCtrlE.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true, cancelable: true }));
      const modeAfterCtrlE2 = stage.dataset.mode;

      return { sourceMode, hasHeadingInSource: sourceVal.includes('## 校验说明'), splitH3, readingHasActiveTa, readingTaskUnchecked, insertedFence, codeBlockCount, switchedToCodeTa, modeAfterCtrlE1, modeAfterCtrlE2 };
    })()`);
    assert.equal(modesTest.sourceMode, 'source');
    assert.equal(modesTest.hasHeadingInSource, true);
    assert.equal(modesTest.splitH3, '分屏补充');
    assert.equal(modesTest.readingHasActiveTa, false);
    assert.equal(modesTest.readingTaskUnchecked, true);
    assert.equal(modesTest.insertedFence, true);
    assert.equal(modesTest.codeBlockCount, 2);
    assert.equal(modesTest.switchedToCodeTa, true, 'clicking another block while editing should switch directly in one click');
    assert.equal(modesTest.modeAfterCtrlE1, 'source', 'Ctrl+E toggles live -> source');
    assert.equal(modesTest.modeAfterCtrlE2, 'live', 'Ctrl+E toggles source -> live');

    // 8. Reset Original Code restores Agent's original source code while PRESERVING all user Markdown notes!
    const afterResetCode = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      card.querySelector('[data-md-reset-code]').click();
      const md = window.ArchifyExplainer.sourceDrawer.getMarkdown('srcA');
      return {
        originalRestored: card.querySelector('pre code').textContent.includes('validate(1)') && !card.querySelector('pre code').textContent.includes('validateFixed'),
        notesPreserved: md.includes('## 校验说明') && md.includes('### 分屏补充'),
        resetCodeDisabled: card.querySelector('[data-md-reset-code]').disabled,
        resetAllEnabled: !card.querySelector('[data-md-reset-all]').disabled,
      };
    })()`);
    assert.equal(afterResetCode.originalRestored, true);
    assert.equal(afterResetCode.notesPreserved, true, 'resetting original code must preserve user notes');
    assert.equal(afterResetCode.resetCodeDisabled, true);
    assert.equal(afterResetCode.resetAllEnabled, true);

    // 9. Reload preserves Markdown docs and resized window geometry via localStorage.
    await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    const reloaded = await pageValue(browser, `(() => {
      const edited = window.ArchifyExplainer.sourceDrawer.getEditedDocs();
      document.querySelector('#order-flow [data-node-id="check"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const box = document.querySelector('.source-card').getBoundingClientRect();
      return {
        hasSrcA: Boolean(edited.srcA && edited.srcA.includes('## 校验说明')),
        persistedWidth: Math.round(box.width),
        mastheadVisible: !document.querySelector('[data-source-notes-toggle]').hidden,
      };
    })()`);
    assert.equal(reloaded.hasSrcA, true);
    assert.ok(reloaded.persistedWidth >= 680, `window resize should persist across reload: ${JSON.stringify(reloaded)}`);
    assert.equal(reloaded.mastheadVisible, true);

    // 10. Reset All clears everything back to clean default state.
    const afterResetAll = await pageValue(browser, `(() => {
      const card = document.querySelector('.source-card');
      card.querySelector('[data-md-download-toggle]').click();
      card.querySelector('[data-md-reset-all]').click();
      return {
        editedKeys: Object.keys(window.ArchifyExplainer.sourceDrawer.getEditedDocs()),
        codeText: card.querySelector('pre code').textContent,
        mastheadHidden: document.querySelector('[data-source-notes-toggle]').hidden,
      };
    })()`);
    assert.deepEqual(afterResetAll.editedKeys, []);
    assert.equal(afterResetAll.codeText, linesA);
    assert.equal(afterResetAll.mastheadHidden, true);

    // 11. Footer Open Viewer button still launches the full interactive Viewer focused on the active node.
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

test('download .md options (current / edited / all), import .md file, and File System Access API local file bind & direct write-back', { skip: !chrome }, async () => {
  const { file } = await renderOrderFlowPage('source-md-e2e-files');
  const browser = await pool.acquire();

  try {
    await browser.resetPage();
    const measured = await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    assert.deepEqual(measured.consoleErrors, []);

    const fileFlows = await pageValue(browser, `(async () => {
      const card = document.querySelector('.source-card');
      // Capture Blob downloads cleanly
      const downloads = [];
      const origCreate = URL.createObjectURL.bind(URL);
      const blobMap = new Map();
      URL.createObjectURL = blob => {
        const u = origCreate(blob);
        blobMap.set(u, blob);
        return u;
      };
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.hasAttribute('download')) {
          downloads.push({ filename: this.getAttribute('download'), blob: blobMap.get(this.href) });
          return;
        }
        return origClick.apply(this, arguments);
      };

      // Mock File System Access API handles to verify full bind / write-back / open / unbind workflow
      const diskWrites = [];
      const mockSaveHandle = {
        name: 'orders-local.md',
        async createWritable() {
          let buf = '';
          return {
            async write(chunk) { buf += String(chunk); },
            async close() { diskWrites.push({ name: 'orders-local.md', content: buf }); },
          };
        },
      };
      const mockOpenHandle = {
        name: 'existing-disk.md',
        async getFile() {
          return new File(['# 磁盘已有笔记\\n\\n\`\`\`ts\\nconst fromDisk = true;\\n\`\`\`\\n'], 'existing-disk.md', { type: 'text/markdown' });
        },
        async createWritable() {
          let buf = '';
          return {
            async write(chunk) { buf += String(chunk); },
            async close() { diskWrites.push({ name: 'existing-disk.md', content: buf }); },
          };
        },
      };
      window.showSaveFilePicker = async () => mockSaveHandle;
      window.showOpenFilePicker = async () => [mockOpenHandle];

      // Open node check and edit its Markdown
      document.querySelector('#order-flow [data-node-id="check"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      window.ArchifyExplainer.sourceDrawer.setMarkdown('srcA', '\`\`\`ts\\nconst editedA = 1;\\n\`\`\`\\n\\n## 节点A笔记\\n');

      // 1. Download menu: current / edited / all
      const dlToggle = card.querySelector('[data-md-download-toggle]');
      dlToggle.click();
      card.querySelector('[data-md-download="current"]').click();
      dlToggle.click();
      card.querySelector('[data-md-download="edited"]').click();
      dlToggle.click();
      card.querySelector('[data-md-download="all"]').click();

      const dlResults = [];
      for (const item of downloads) {
        dlResults.push({ filename: item.filename, text: await item.blob.text() });
      }

      // 2. Import a .md file via file input
      const input = card.querySelector('[data-md-file-input]');
      const dt = new DataTransfer();
      dt.items.add(new File(['# 导入标题\\n\\n\`\`\`ts\\nconst importedVal = 99;\\n\`\`\`\\n'], 'imported.md', { type: 'text/markdown' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 40));
      const importedH1 = card.querySelector('.source-md-h1')?.textContent;
      const importedCode = card.querySelector('pre code')?.textContent;

      // 3. Local File Binding (Save & Bind -> Edit marks unsaved -> Ctrl+S writes back to disk -> Open & Bind -> Unbind)
      const localWrapVisible = !card.querySelector('[data-md-local-wrap]').hidden;
      const localToggle = card.querySelector('[data-md-local-toggle]');
      localToggle.click();
      card.querySelector('[data-md-local-bind]').click();
      await new Promise(r => setTimeout(r, 40));
      const statusAfterBind = card.querySelector('[data-source-md-status]').textContent;
      const unsavedAfterBind = card.querySelector('[data-source-md-status]').dataset.unsaved;

      // Edit in source mode -> status becomes unsaved to disk -> Ctrl+S writes directly back
      card.querySelector('[data-md-mode="source"]').click();
      const ta = card.querySelector('[data-source-md-source]');
      ta.value += '\\n新增本地写回行\\n';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      const unsavedAfterEdit = card.querySelector('[data-source-md-status]').dataset.unsaved;
      ta.focus();
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 40));
      const unsavedAfterCtrlS = card.querySelector('[data-source-md-status]').dataset.unsaved;

      // Open & bind existing disk file
      localToggle.click();
      card.querySelector('[data-md-local-open]').click();
      await new Promise(r => setTimeout(r, 40));
      const openedFromDiskMd = window.ArchifyExplainer.sourceDrawer.getMarkdown('srcA');
      const statusAfterOpenDisk = card.querySelector('[data-source-md-status]').textContent;

      // Unbind
      localToggle.click();
      card.querySelector('[data-md-local-unbind]').click();
      const statusAfterUnbind = card.querySelector('[data-source-md-status]').textContent;

      return {
        dlResults,
        importedH1,
        importedCode,
        localWrapVisible,
        statusAfterBind,
        unsavedAfterBind,
        unsavedAfterEdit,
        unsavedAfterCtrlS,
        diskWrites,
        openedFromDiskMd,
        statusAfterOpenDisk,
        statusAfterUnbind,
      };
    })()`);

    assert.equal(fileFlows.dlResults.length, 3);
    assert.ok(fileFlows.dlResults[0].filename.endsWith('.md'));
    assert.ok(fileFlows.dlResults[0].text.includes('## 节点A笔记') && !fileFlows.dlResults[0].text.includes('store.insert'));
    assert.ok(fileFlows.dlResults[1].filename.includes('notes') && fileFlows.dlResults[1].text.includes('## 校验参数') && !fileFlows.dlResults[1].text.includes('store.insert'));
    assert.ok(fileFlows.dlResults[2].filename.includes('all-sources') && fileFlows.dlResults[2].text.includes('## 校验参数') && fileFlows.dlResults[2].text.includes('## 写入落库'));

    assert.equal(fileFlows.importedH1, '导入标题');
    assert.equal(fileFlows.importedCode, 'const importedVal = 99;');

    assert.equal(fileFlows.localWrapVisible, true);
    assert.ok(fileFlows.statusAfterBind.includes('orders-local.md') && fileFlows.statusAfterBind.includes('已同步'));
    assert.equal(fileFlows.unsavedAfterBind, 'false');
    assert.equal(fileFlows.unsavedAfterEdit, 'true');
    assert.equal(fileFlows.unsavedAfterCtrlS, 'false');
    assert.equal(fileFlows.diskWrites.length, 2);
    assert.ok(fileFlows.diskWrites[0].content.includes('const importedVal = 99;'));
    assert.ok(fileFlows.diskWrites[1].content.includes('新增本地写回行'));
    assert.ok(fileFlows.openedFromDiskMd.includes('const fromDisk = true;'));
    assert.ok(fileFlows.statusAfterOpenDisk.includes('existing-disk.md'));
    assert.ok(fileFlows.statusAfterUnbind.includes('已自动保存'));
  } finally {
    await browser.close();
  }
});

test('long source code renders cleanly without nested box clipping, preserves horizontal overflow, and aligns line numbers', { skip: !chrome }, async () => {
  const { renderExplainer } = await import('../archify/explainer/render.mjs');
  const { compileExplainerDiagram, prepareExplainerDiagrams } = await import('../archify/explainer/diagrams.mjs');

  const lines = Array.from({ length: 240 }, (_, i) => (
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
        lines: [1, 241],
        revision: '1234567890abcdef1234567890abcdef12345678',
        text: lines.join('\n'),
      },
    },
  };
  const doc = formalDocument();
  doc.meta.id = 'source-md-long';
  doc.meta.locale = 'zh-CN';
  doc.sources = [{ id: 'srcLong', title: 'Long source file', path: 'src/long.ts', lines: [1, 241] }];
  doc.panels = [{
    id: 'flow-panel',
    title: '长文件渲染测试',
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
  const file = artifact('source-md-long', renderExplainer(doc, { preparedDiagrams, preparedSources, sourceText: JSON.stringify(doc) }));
  const browser = await pool.acquire();

  try {
    await browser.resetPage();
    const measured = await inspectPublicHtml(browser, { artifactPath: file, width: 1440, height: 900, keyboard: false });
    assert.deepEqual(measured.consoleErrors, []);

    const result = await pageValue(browser, `(() => {
      document.querySelector('#align-flow [data-node-id="step1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const card = document.querySelector('.source-card');
      const live = card.querySelector('[data-source-md-live]');
      const pre = card.querySelector('pre.source-md-pre');
      live.scrollTop = live.scrollHeight;
      const lns = card.querySelectorAll('.source-md-ln');
      const rows = card.querySelectorAll('.source-md-crow');
      const lastLn = lns[lns.length - 1];
      const lastRow = rows[rows.length - 1];
      return {
        preOverflowsHorizontally: pre.scrollWidth > pre.clientWidth,
        lineCount: lns.length,
        verticalDelta: Math.abs(lastLn.getBoundingClientRect().top - lastRow.getBoundingClientRect().top),
        lastRowText: lastRow.textContent,
        codeWrapMaxHeight: getComputedStyle(card.querySelector('.source-md-codewrap')).maxHeight,
      };
    })()`);

    assert.equal(result.preOverflowsHorizontally, true);
    assert.equal(result.lineCount, 241);
    assert.ok(result.verticalDelta <= 1, `gutter and code row must align: ${JSON.stringify(result)}`);
    assert.equal(result.lastRowText, '  将');
    assert.equal(result.codeWrapMaxHeight, 'none', 'code block must flow naturally inside the Markdown editor without a cramped fixed-height box');
  } finally {
    await browser.close();
  }
});
