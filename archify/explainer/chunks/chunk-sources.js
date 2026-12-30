window.__archifyRegisterChunk('sources', ctx => {
  const {root, prepared, byId, all, focus, showText, hoverFocus, domEl, notify, copyText, messages, formatMessage, publicApi} = ctx;
  const allowRelative = prepared.document?.meta?.allow_relative_links === true;

  const KEYWORDS = new Set([
    'export', 'import', 'from', 'function', 'const', 'let', 'var', 'if', 'else',
    'for', 'of', 'in', 'while', 'return', 'try', 'catch', 'finally', 'throw',
    'new', 'typeof', 'instanceof', 'continue', 'break', 'switch', 'case', 'default',
    'async', 'await', 'class', 'extends', 'def', 'fn', 'pub', 'struct', 'impl',
    'func', 'package', 'type', 'interface', 'true', 'false', 'null', 'undefined', 'None',
  ]);

  function isHashCommentLang(filePath = '') {
    return /\.(?:py|sh|bash|zsh|ya?ml|rb|toml|ini|conf|env|r)$/i.test(filePath);
  }

  function fenceLangFor(filePath = '') {
    const ext = String(filePath || '').split('.').at(-1)?.toLowerCase() || '';
    const map = {
      ts: 'ts', tsx: 'tsx', js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx',
      py: 'python', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin',
      rb: 'ruby', sh: 'bash', bash: 'bash', zsh: 'bash', yml: 'yaml',
      yaml: 'yaml', json: 'json', md: 'markdown', css: 'css', html: 'html',
      sql: 'sql', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp',
    };
    return map[ext] || '';
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightLine(line, hashComment = false) {
    let out = '';
    let i = 0;
    const n = line.length;
    while (i < n) {
      const ch = line[i];
      if ((!hashComment && ch === '/' && line[i + 1] === '/') || (hashComment && ch === '#')) {
        out += `<span class="source-tok-cmt">${escapeHtml(line.slice(i))}</span>`;
        break;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        const quote = ch;
        let j = i + 1;
        while (j < n) {
          if (line[j] === '\\') { j += 2; continue; }
          if (line[j] === quote) { j++; break; }
          j++;
        }
        out += `<span class="source-tok-str">${escapeHtml(line.slice(i, j))}</span>`;
        i = j;
        continue;
      }
      if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
        let j = i;
        while (j < n && /[0-9._]/.test(line[j])) j++;
        out += `<span class="source-tok-num">${escapeHtml(line.slice(i, j))}</span>`;
        i = j;
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        let j = i;
        while (j < n && /[A-Za-z0-9_$]/.test(line[j])) j++;
        const word = line.slice(i, j);
        if (KEYWORDS.has(word)) out += `<span class="source-tok-kw">${escapeHtml(word)}</span>`;
        else if (line[j] === '(') out += `<span class="source-tok-fn">${escapeHtml(word)}</span>`;
        else out += escapeHtml(word);
        i = j;
        continue;
      }
      out += escapeHtml(ch);
      i++;
    }
    return out;
  }

  function formatRange(startLine, endLine) {
    return startLine === endLine ? `L${startLine}` : `L${startLine}–L${endLine}`;
  }

  function autoResizeTextarea(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(52, ta.scrollHeight)}px`;
  }

  function setupSourceDrawer() {
    const card = document.querySelector('.source-card');
    if (!card) return;
    const sources = prepared.preparedSources?.sources || {};
    const docSources = prepared.document?.sources || [];

    const tabsEl = card.querySelector('[data-source-nb-tabs]');
    const nodeNavEl = card.querySelector('[data-source-node-nav]');
    const prevNodeBtn = card.querySelector('[data-source-nav="prev"]');
    const nextNodeBtn = card.querySelector('[data-source-nav="next"]');
    const navPosEl = card.querySelector('[data-source-nav-pos]');
    const pinBtn = card.querySelector('[data-source-pin]');
    const closeBtn = card.querySelector('[data-source-close]');

    const header = card.querySelector('.source-drawer-header');
    const icon = header.querySelector('.source-icon');
    const sourceTitle = header.querySelector('.source-head b');
    const locationEl = header.querySelector('.source-where');
    const citationEl = header.querySelector('.source-number');

    const toolbar = card.querySelector('[data-source-nb-toolbar]');
    const addNoteBtn = card.querySelector('[data-source-add-note]');
    const copyMdBtn = card.querySelector('[data-source-copy-md]');
    const exportAllBtn = card.querySelector('[data-source-export-all]');
    const clearBtn = card.querySelector('[data-source-clear]');

    const context = card.querySelector('.source-content');
    const canvasEl = card.querySelector('[data-source-nb-canvas]');
    const noteEl = card.querySelector('[data-source-fallback-note]');

    const statusEl = card.querySelector('[data-source-nb-status]');
    const summaryEl = card.querySelector('[data-source-block-summary]');

    const footer = card.querySelector('footer');
    const paragraphLink = footer.querySelector('[data-source-link="paragraph"]');
    const pinBadge = footer.querySelector('[data-source-link="pin"]');
    const openViewerBtn = footer.querySelector('[data-source-open-viewer]');
    const websiteLink = footer.querySelector('[data-source-link="website"]');

    const mastheadToggle = document.querySelector('[data-source-notes-toggle]');
    const mastheadCountEl = mastheadToggle?.querySelector('[data-source-note-count]');

    function pageAddress() {
      try {
        const url = new URL(location.href);
        url.hash = '';
        const parts = url.search.slice(1).split('&').filter(Boolean);
        const retained = parts.filter(part => !/^theme=(auto|light|dark)$/.test(part));
        url.search = retained.length ? retained.join('&') : '';
        return url.href;
      } catch {
        return location.pathname || 'explainer';
      }
    }
    const artifactId = root.dataset.artifact || 'explainer';
    const storageKey = `archify-source-notes:v1:${JSON.stringify([artifactId, pageAddress()])}`;

    // Index source-bound diagram nodes so we can show file tabs, step between nodes, and badge noted nodes.
    const diagramEntries = new Map();
    const nodeBySource = new Map();
    const allNodeEntries = [];
    all('.diagram-preview[data-node-sources],.diagram-preview[data-node-blocks]').forEach(preview => {
      let map = {}, blocks = {};
      try { map = JSON.parse(preview.dataset.nodeSources || '{}'); blocks = JSON.parse(preview.dataset.nodeBlocks || '{}'); } catch {}
      const diagramId = preview.closest('.block')?.id || '';
      const list = [];
      all('[data-node-id]', preview).forEach(node => {
        const nodeId = node.dataset.nodeId;
        const sourceId = Object.hasOwn(map, nodeId) ? map[nodeId] : '';
        const blockId = Object.hasOwn(blocks, nodeId) ? blocks[nodeId] : '';
        if (!sourceId && !blockId) return;
        const label = node.getAttribute('data-node-label') || nodeId;
        const entry = { node, nodeId, label, sourceId, blockId, diagramId, preview };
        allNodeEntries.push(entry);
        if (sourceId) {
          list.push(entry);
          if (!nodeBySource.has(sourceId)) nodeBySource.set(sourceId, entry);
        }
      });
      if (diagramId && list.length) diagramEntries.set(diagramId, list);
    });

    const sourceLookup = id => (id && (sources[id] || docSources.find(entry => entry.id === id))) || {};
    const sourceLinesFor = id => {
      const src = sourceLookup(id);
      if (!src.path || typeof src.text !== 'string') return null;
      const lines = src.text.split('\n');
      const first = src.lines?.[0] || 1;
      return { lines, first, last: first + lines.length - 1, source: src };
    };

    let blockSeq = 1;
    const nextBlockId = prefix => `${prefix}_${Date.now().toString(36)}_${blockSeq++}`;

    function defaultBlocks() {
      return [{ id: 'src', kind: 'source', collapsed: false }];
    }

    function sanitizeBlocks(id, rawBlocks) {
      const info = sourceLinesFor(id);
      if (!info) return null;
      const list = Array.isArray(rawBlocks) ? rawBlocks : [];
      const clean = [];
      const seen = new Set();
      let hasSource = false;
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        if (raw.kind === 'source') {
          if (hasSource) continue;
          hasSource = true;
          clean.push({ id: 'src', kind: 'source', collapsed: Boolean(raw.collapsed) });
        } else if (raw.kind === 'note' && typeof raw.text === 'string') {
          const bid = typeof raw.id === 'string' && raw.id && !seen.has(raw.id) ? raw.id : nextBlockId('n');
          seen.add(bid);
          clean.push({ id: bid, kind: 'note', text: raw.text });
        } else if (raw.kind === 'quote' && Number.isInteger(raw.startLine) && Number.isInteger(raw.endLine)) {
          const a = Math.max(info.first, Math.min(info.last, raw.startLine));
          const b = Math.max(info.first, Math.min(info.last, raw.endLine));
          const startLine = Math.min(a, b);
          const endLine = Math.max(a, b);
          const bid = typeof raw.id === 'string' && raw.id && !seen.has(raw.id) ? raw.id : nextBlockId('q');
          seen.add(bid);
          clean.push({ id: bid, kind: 'quote', startLine, endLine });
        }
      }
      if (!hasSource) clean.unshift({ id: 'src', kind: 'source', collapsed: false });
      return clean;
    }

    function isMeaningfulNotebook(blocks) {
      if (!Array.isArray(blocks) || !blocks.length) return false;
      return blocks.some(b =>
        (b.kind === 'note' && b.text.trim().length > 0)
        || b.kind === 'quote'
        || (b.kind === 'source' && b.collapsed),
      );
    }

    function compactForPersistence(blocks) {
      // Keep non-empty notes, all extracted quote blocks, and the source block.
      const pruned = blocks.filter(b => b.kind !== 'note' || b.text.trim().length > 0);
      return isMeaningfulNotebook(pruned) ? pruned : null;
    }

    // Independent notebook store: { [sourceId]: { blocks: [...] } }. Never modifies source files.
    let notebooks = Object.create(null);
    function sanitizeAllNotebooks(raw) {
      const clean = Object.create(null);
      if (!raw || typeof raw !== 'object') return clean;
      for (const [id, entry] of Object.entries(raw)) {
        const blocks = sanitizeBlocks(id, Array.isArray(entry) ? entry : entry?.blocks);
        const persisted = blocks ? compactForPersistence(blocks) : null;
        if (persisted) clean[id] = { blocks: persisted };
      }
      return clean;
    }
    function loadEmbeddedNotes() {
      const el = byId('archify-source-notes');
      if (!el) return Object.create(null);
      try {
        const parsed = JSON.parse(el.textContent || '{}');
        return sanitizeAllNotebooks(parsed?.notebooks || parsed?.notes || parsed);
      } catch {
        return Object.create(null);
      }
    }
    function readStorageNotes() {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw === null) return null;
        const parsed = JSON.parse(raw);
        return sanitizeAllNotebooks(parsed?.notebooks || parsed?.notes || parsed);
      } catch {
        return null;
      }
    }
    function persistNotebooks() {
      const toStore = Object.create(null);
      for (const [id, entry] of Object.entries(notebooks)) {
        const persisted = compactForPersistence(entry.blocks);
        if (persisted) toStore[id] = { blocks: persisted };
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify({ version: 1, artifactId, notebooks: toStore }));
      } catch {}
    }

    const storedNotes = readStorageNotes();
    notebooks = storedNotes !== null ? storedNotes : loadEmbeddedNotes();

    function ensureBlocks(id) {
      if (!Object.hasOwn(notebooks, id)) notebooks[id] = { blocks: defaultBlocks() };
      return notebooks[id].blocks;
    }
    function hasSavedNotes(id) {
      return Boolean(id && Object.hasOwn(notebooks, id) && isMeaningfulNotebook(notebooks[id].blocks));
    }
    function notedSourceIds() {
      return Object.keys(notebooks).filter(hasSavedNotes);
    }

    // Drawer runtime state.
    let hideTimer;
    let opener = null;
    let pinned = false;
    let current = null; // { id, blockId, diagramId, nodeId, nodeLabel, first, source, hasCode }
    let activeNodeEl = null;
    let suppressFocusOpen = false;
    // Line selection inside the read-only source block (1-based file line numbers).
    let selection = null; // { anchor, start, end }
    let dragSelecting = false;

    window.addEventListener('pointerup', () => { dragSelecting = false; });

    function clearActiveNode() {
      if (activeNodeEl) {
        activeNodeEl.classList.remove('is-source-active');
        activeNodeEl = null;
      }
    }
    function setActiveNode(node) {
      if (activeNodeEl === node) return;
      clearActiveNode();
      if (node) {
        node.classList.add('is-source-active');
        activeNodeEl = node;
      }
    }
    function updatePinnedUI() {
      card.dataset.pinned = String(pinned);
      pinBtn.setAttribute('aria-pressed', String(pinned));
      const label = pinned ? messages.sourceUnpin : messages.sourcePin;
      pinBtn.title = label;
      pinBtn.setAttribute('aria-label', label);
    }

    function updateStatusAndToolbar() {
      const notedIds = notedSourceIds();
      if (exportAllBtn) exportAllBtn.hidden = notedIds.length < 1;
      if (!current?.hasCode) {
        toolbar.hidden = true;
        statusEl.hidden = true;
        return;
      }
      toolbar.hidden = false;
      statusEl.hidden = false;
      const blocks = Object.hasOwn(notebooks, current.id) ? notebooks[current.id].blocks : defaultBlocks();
      const noteCount = blocks.filter(b => b.kind === 'note' && b.text.trim().length > 0).length;
      const quoteCount = blocks.filter(b => b.kind === 'quote').length;
      clearBtn.disabled = !hasSavedNotes(current.id) && blocks.length <= 1;
      const info = sourceLinesFor(current.id);
      summaryEl.textContent = (noteCount > 0 || quoteCount > 0)
        ? formatMessage(messages.sourceBlockSummary, noteCount, quoteCount)
        : formatMessage(messages.sourceLineCount, info ? info.lines.length : 0);
    }

    function updateBadgesAndTabs() {
      const notedIds = notedSourceIds();
      const count = notedIds.length;
      if (mastheadCountEl) mastheadCountEl.textContent = String(count);
      if (mastheadToggle) {
        mastheadToggle.hidden = count === 0;
        mastheadToggle.setAttribute('aria-expanded', String(!card.hidden));
      }
      for (const entry of allNodeEntries) {
        const has = Boolean(entry.sourceId && hasSavedNotes(entry.sourceId));
        entry.node.classList.toggle('has-source-notes', has);
        if (has) entry.node.dataset.sourceNoted = 'true';
        else delete entry.node.dataset.sourceNoted;
      }
      updateStatusAndToolbar();
      renderFileTabs();
    }

    function renderFileTabs() {
      const list = current?.diagramId ? diagramEntries.get(current.diagramId) : null;
      if (!list || list.length < 2) {
        tabsEl.replaceChildren();
        return;
      }
      const tabs = list.map(entry => {
        const src = sourceLookup(entry.sourceId);
        const fileShort = src.path ? src.path.split('/').at(-1) : entry.label;
        const active = current?.nodeId === entry.nodeId;
        const noted = hasSavedNotes(entry.sourceId);
        const kids = [domEl('span', {}, fileShort)];
        if (noted) kids.push(domEl('span', { class: 'source-nb-tab-dot', 'aria-hidden': 'true' }));
        const btn = domEl('button', {
          type: 'button',
          role: 'tab',
          class: 'source-nb-tab',
          'aria-selected': String(active),
          'data-nb-tab-node': entry.nodeId,
          title: `${entry.label}${src.path ? ` · ${src.path}` : ''}`,
        }, ...kids);
        btn.addEventListener('click', () => {
          show(entry.node, entry.sourceId, entry.blockId, {
            pin: true,
            diagramId: entry.diagramId,
            nodeId: entry.nodeId,
            nodeLabel: entry.label,
          });
        });
        return btn;
      });
      tabsEl.replaceChildren(...tabs);
    }

    function closeDrawer(restoreFocus = false) {
      clearTimeout(hideTimer);
      pinned = false;
      selection = null;
      updatePinnedUI();
      card.hidden = true;
      clearActiveNode();
      updateBadgesAndTabs();
      if (restoreFocus && opener) {
        suppressFocusOpen = true;
        try { focus(opener); } finally { suppressFocusOpen = false; }
      }
    }

    const scheduleHide = () => {
      if (pinned) return;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!pinned && !card.contains(document.activeElement)) {
          card.hidden = true;
          clearActiveNode();
          updateBadgesAndTabs();
        }
      }, 160);
    };

    card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    card.addEventListener('mouseleave', scheduleHide);
    card.addEventListener('focusin', () => clearTimeout(hideTimer));
    card.addEventListener('focusout', scheduleHide);
    card.addEventListener('pointerdown', () => {
      if (!pinned && !card.hidden) {
        pinned = true;
        updatePinnedUI();
      }
    });

    pinBtn.addEventListener('click', () => {
      pinned = !pinned;
      updatePinnedUI();
    });
    closeBtn.addEventListener('click', () => closeDrawer(true));

    function syncSelectionUI() {
      const selBar = canvasEl.querySelector('[data-source-selbar]');
      const codeBody = canvasEl.querySelector('[data-source-code-body]');
      if (!codeBody) return;
      const start = selection ? selection.start : -1;
      const end = selection ? selection.end : -1;
      codeBody.querySelectorAll('.source-code-ln[data-source-line]').forEach(btn => {
        const ln = Number(btn.dataset.sourceLine);
        btn.setAttribute('aria-pressed', String(start > 0 && ln >= start && ln <= end));
      });
      codeBody.querySelectorAll('.source-code-row[data-source-line]').forEach(row => {
        const ln = Number(row.dataset.sourceLine);
        row.dataset.selected = String(start > 0 && ln >= start && ln <= end);
      });
      if (!selBar) return;
      selBar.replaceChildren();
      if (selection) {
        selBar.dataset.selecting = 'true';
        const rangeLabel = formatRange(selection.start, selection.end);
        const lineCount = selection.end - selection.start + 1;
        const extractBtn = domEl('button', {
          type: 'button',
          class: 'source-mini-btn source-mini-btn--primary',
          'data-source-extract-quote': 'true',
        }, messages.sourceExtractQuote);
        extractBtn.addEventListener('click', extractSelectedQuote);

        const copySelBtn = domEl('button', {
          type: 'button',
          class: 'source-mini-btn',
          'data-source-copy-selected': 'true',
        }, messages.sourceCopySelected);
        copySelBtn.addEventListener('click', async () => {
          const info = current && sourceLinesFor(current.id);
          if (!info || !selection) return;
          const text = info.lines.slice(selection.start - info.first, selection.end - info.first + 1).join('\n');
          try { await copyText(text, true); notify(messages.sourceCopied); }
          catch { notify(messages.snippetCopyFailed); }
        });

        const cancelBtn = domEl('button', {
          type: 'button',
          class: 'source-nb-act',
          'data-source-cancel-select': 'true',
        }, messages.sourceCancelSelect);
        cancelBtn.addEventListener('click', () => {
          selection = null;
          syncSelectionUI();
        });

        selBar.append(
          domEl('span', {}, formatMessage(messages.sourceSelectedLines, rangeLabel, lineCount)),
          domEl('span', { class: 'source-nb-selbar-actions' }, extractBtn, copySelBtn, cancelBtn),
        );
      } else {
        selBar.dataset.selecting = 'false';
        selBar.append(domEl('span', {}, messages.sourceSelectHint));
      }
    }

    function selectLine(ln, extend = false) {
      pinned = true;
      updatePinnedUI();
      if (extend && selection) {
        selection = {
          anchor: selection.anchor,
          start: Math.min(selection.anchor, ln),
          end: Math.max(selection.anchor, ln),
        };
      } else if (selection && selection.start === ln && selection.end === ln) {
        selection = null;
      } else {
        selection = { anchor: ln, start: ln, end: ln };
      }
      syncSelectionUI();
    }

    function insertNoteAt(index, initialText = '') {
      if (!current?.hasCode) return;
      pinned = true;
      updatePinnedUI();
      const blocks = ensureBlocks(current.id);
      const block = { id: nextBlockId('n'), kind: 'note', text: initialText };
      const at = Math.max(0, Math.min(blocks.length, index));
      blocks.splice(at, 0, block);
      persistNotebooks();
      renderNotebook({ focusBlockId: block.id });
      updateBadgesAndTabs();
    }

    function extractSelectedQuote() {
      if (!current?.hasCode || !selection) return;
      pinned = true;
      updatePinnedUI();
      const blocks = ensureBlocks(current.id);
      const quoteBlock = {
        id: nextBlockId('q'),
        kind: 'quote',
        startLine: selection.start,
        endLine: selection.end,
      };
      const followNote = { id: nextBlockId('n'), kind: 'note', text: '' };
      const srcIdx = blocks.findIndex(b => b.kind === 'source');
      const insertAt = srcIdx >= 0 ? srcIdx + 1 : blocks.length;
      blocks.splice(insertAt, 0, quoteBlock, followNote);
      selection = null;
      persistNotebooks();
      renderNotebook({ focusBlockId: followNote.id });
      updateBadgesAndTabs();
    }

    function moveBlock(blockId, delta) {
      if (!current?.hasCode) return;
      const blocks = ensureBlocks(current.id);
      const idx = blocks.findIndex(b => b.id === blockId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= blocks.length) return;
      pinned = true;
      updatePinnedUI();
      const [item] = blocks.splice(idx, 1);
      blocks.splice(nextIdx, 0, item);
      persistNotebooks();
      renderNotebook();
      updateBadgesAndTabs();
    }

    function removeBlock(blockId) {
      if (!current?.hasCode) return;
      const blocks = ensureBlocks(current.id);
      const idx = blocks.findIndex(b => b.id === blockId);
      if (idx < 0 || blocks[idx].kind === 'source') return;
      pinned = true;
      updatePinnedUI();
      blocks.splice(idx, 1);
      if (!isMeaningfulNotebook(blocks) && blocks.length === 1) delete notebooks[current.id];
      persistNotebooks();
      renderNotebook();
      updateBadgesAndTabs();
    }

    function jumpToSourceRange(startLine, endLine) {
      if (!current?.hasCode) return;
      const blocks = ensureBlocks(current.id);
      const srcBlock = blocks.find(b => b.kind === 'source');
      if (srcBlock && srcBlock.collapsed) {
        srcBlock.collapsed = false;
        persistNotebooks();
        renderNotebook();
      }
      const codeBody = canvasEl.querySelector('[data-source-code-body]');
      if (!codeBody) return;
      const targetRow = codeBody.querySelector(`.source-code-row[data-source-line="${startLine}"]`);
      if (targetRow) targetRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
      codeBody.querySelectorAll('.source-code-row[data-source-line]').forEach(row => {
        const ln = Number(row.dataset.sourceLine);
        if (ln >= startLine && ln <= endLine) {
          row.dataset.flash = 'true';
          setTimeout(() => { delete row.dataset.flash; }, 900);
        }
      });
    }

    function buildReadOnlyCodeBody(info, startLine, endLine, interactive) {
      const hashComment = isHashCommentLang(info.source.path);
      const gutter = domEl('div', { class: 'source-code-gutter', 'aria-hidden': interactive ? 'false' : 'true' });
      // Use <pre> ONLY for the full interactive source block so `.source-card pre` always resolves to the full source.
      const preTag = interactive ? 'pre' : 'div';
      const pre = domEl(preTag, { class: 'source-code-pre' });
      const code = domEl('code', {});
      const gFrag = document.createDocumentFragment();
      const cFrag = document.createDocumentFragment();

      const fromIdx = Math.max(0, startLine - info.first);
      const toIdx = Math.min(info.lines.length - 1, endLine - info.first);
      let pointerHandledLine = false;
      for (let i = fromIdx; i <= toIdx; i++) {
        const ln = info.first + i;
        if (interactive) {
          const lnBtn = domEl('button', {
            type: 'button',
            class: 'source-code-ln',
            'data-source-line': String(ln),
            'aria-pressed': 'false',
          }, String(ln));
          lnBtn.addEventListener('pointerdown', ev => {
            if (ev.button !== 0) return;
            ev.preventDefault();
            pointerHandledLine = true;
            dragSelecting = true;
            selectLine(ln, ev.shiftKey);
            setTimeout(() => { pointerHandledLine = false; }, 0);
          });
          lnBtn.addEventListener('pointerenter', () => {
            if (dragSelecting) selectLine(ln, true);
          });
          lnBtn.addEventListener('click', ev => {
            if (pointerHandledLine) { pointerHandledLine = false; return; }
            selectLine(ln, ev.shiftKey);
          });
          lnBtn.addEventListener('keydown', ev => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              selectLine(ln, ev.shiftKey);
            }
          });
          gFrag.appendChild(lnBtn);
        } else {
          gFrag.appendChild(domEl('span', { class: 'source-code-ln source-code-ln--static' }, String(ln)));
        }

        const row = domEl('span', {
          class: 'source-code-row',
          'data-source-line': String(ln),
        });
        row.innerHTML = highlightLine(info.lines[i], hashComment);
        if (i > fromIdx) cFrag.appendChild(document.createTextNode('\n'));
        cFrag.appendChild(row);
      }

      gutter.appendChild(gFrag);
      code.appendChild(cFrag);
      pre.appendChild(code);

      const body = domEl('div', {
        class: `source-code-body${interactive ? '' : ' source-code-body--quote'}`,
        ...(interactive ? { 'data-source-code-body': 'true' } : {}),
      }, gutter, pre);
      return body;
    }

    function buildBlockOrderActions(block, idx, total, extraButtons = []) {
      const upBtn = domEl('button', {
        type: 'button',
        class: 'source-nb-act',
        'data-block-action': 'move-up',
        disabled: idx === 0,
        title: messages.sourceMoveUp,
        'aria-label': messages.sourceMoveUp,
      }, '↑');
      upBtn.addEventListener('click', () => moveBlock(block.id, -1));

      const downBtn = domEl('button', {
        type: 'button',
        class: 'source-nb-act',
        'data-block-action': 'move-down',
        disabled: idx === total - 1,
        title: messages.sourceMoveDown,
        'aria-label': messages.sourceMoveDown,
      }, '↓');
      downBtn.addEventListener('click', () => moveBlock(block.id, 1));

      const insertBelowBtn = domEl('button', {
        type: 'button',
        class: 'source-nb-act',
        'data-block-action': 'insert-below',
        title: messages.sourceInsertBelow,
      }, messages.sourceInsertBelow);
      insertBelowBtn.addEventListener('click', () => insertNoteAt(idx + 1));

      const items = [upBtn, downBtn, insertBelowBtn, ...extraButtons];
      if (block.kind !== 'source') {
        const rmBtn = domEl('button', {
          type: 'button',
          class: 'source-nb-act source-nb-act--danger',
          'data-block-action': 'remove',
          title: messages.sourceRemoveBlock,
          'aria-label': messages.sourceRemoveBlock,
        }, '×');
        rmBtn.addEventListener('click', () => removeBlock(block.id));
        items.push(rmBtn);
      }
      return domEl('span', { class: 'source-nb-block-actions' }, ...items);
    }

    function renderNotebook(opts = {}) {
      if (!current?.hasCode) {
        canvasEl.hidden = true;
        canvasEl.replaceChildren();
        updateStatusAndToolbar();
        return;
      }
      const info = sourceLinesFor(current.id);
      if (!info) return;
      canvasEl.hidden = false;
      const blocks = Object.hasOwn(notebooks, current.id) ? notebooks[current.id].blocks : defaultBlocks();
      const frag = document.createDocumentFragment();
      let focusEl = null;

      // Top quick-insert slot so the user can effortlessly write notes ABOVE the source code block.
      if (blocks[0]?.kind !== 'note') {
        const topSlot = domEl('button', {
          type: 'button',
          class: 'source-nb-slot',
          'data-nb-add-top': 'true',
        }, messages.sourceAddNoteAbove);
        topSlot.addEventListener('click', () => insertNoteAt(0));
        frag.appendChild(topSlot);
      }

      blocks.forEach((block, idx) => {
        if (block.kind === 'note') {
          const ta = domEl('textarea', {
            class: 'source-nb-textarea',
            rows: '2',
            'data-nb-note-input': block.id,
            placeholder: messages.sourceNotePlaceholder,
            'aria-label': messages.sourceNoteLabel,
          });
          ta.value = block.text;
          ta.addEventListener('input', () => {
            pinned = true;
            updatePinnedUI();
            const liveBlocks = ensureBlocks(current.id);
            const liveBlock = liveBlocks.find(b => b.id === block.id);
            if (liveBlock) liveBlock.text = ta.value;
            autoResizeTextarea(ta);
            persistNotebooks();
            updateBadgesAndTabs();
          });
          ta.addEventListener('keydown', ev => {
            if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
              ev.preventDefault();
              persistNotebooks();
              notify(messages.sourceNotesSaved);
            }
          });
          const head = domEl('div', { class: 'source-nb-block-head' },
            domEl('span', { class: 'source-nb-block-meta' }, domEl('span', {}, messages.sourceNoteLabel)),
            buildBlockOrderActions(block, idx, blocks.length),
          );
          const cardEl = domEl('section', {
            class: 'source-nb-block source-nb-block--note',
            'data-nb-block': block.id,
            'data-nb-kind': 'note',
          }, head, ta);
          frag.appendChild(cardEl);
          if (opts.focusBlockId === block.id) focusEl = ta;
        } else if (block.kind === 'quote') {
          const rangeLabel = formatRange(block.startLine, block.endLine);
          const rangeBtn = domEl('button', {
            type: 'button',
            class: 'source-nb-range-btn',
            'data-quote-jump': `${block.startLine}-${block.endLine}`,
            title: `${info.source.path}:${rangeLabel}`,
          }, `${rangeLabel} ↗`);
          rangeBtn.addEventListener('click', () => jumpToSourceRange(block.startLine, block.endLine));

          const copyBtn = domEl('button', {
            type: 'button',
            class: 'source-nb-act',
            'data-block-action': 'copy-quote',
          }, messages.sourceCopy);
          copyBtn.addEventListener('click', async () => {
            const snippet = info.lines.slice(block.startLine - info.first, block.endLine - info.first + 1).join('\n');
            try { await copyText(snippet, true); notify(messages.sourceCopied); }
            catch { notify(messages.snippetCopyFailed); }
          });

          const head = domEl('div', { class: 'source-nb-block-head' },
            domEl('span', { class: 'source-nb-block-meta' },
              domEl('span', {}, messages.sourceQuoteLabel),
              rangeBtn,
              domEl('span', { class: 'source-nb-pill source-nb-pill--ro' }, messages.sourceReadOnlyBadge),
            ),
            buildBlockOrderActions(block, idx, blocks.length, [copyBtn]),
          );
          const body = buildReadOnlyCodeBody(info, block.startLine, block.endLine, false);
          frag.appendChild(domEl('section', {
            class: 'source-nb-block source-nb-block--quote',
            'data-nb-block': block.id,
            'data-nb-kind': 'quote',
            'data-quote-start': String(block.startLine),
            'data-quote-end': String(block.endLine),
          }, head, body));
        } else if (block.kind === 'source') {
          const collapseBtn = domEl('button', {
            type: 'button',
            class: 'source-nb-act',
            'data-block-action': 'toggle-collapse',
            'aria-expanded': String(!block.collapsed),
          }, block.collapsed ? messages.sourceExpand : messages.sourceCollapse);
          collapseBtn.addEventListener('click', () => {
            pinned = true;
            updatePinnedUI();
            const liveBlocks = ensureBlocks(current.id);
            const liveSrc = liveBlocks.find(b => b.kind === 'source');
            if (liveSrc) liveSrc.collapsed = !liveSrc.collapsed;
            persistNotebooks();
            renderNotebook();
            updateBadgesAndTabs();
          });

          const copyBtn = domEl('button', {
            type: 'button',
            class: 'source-nb-act',
            'data-block-action': 'copy-source',
          }, messages.sourceCopy);
          copyBtn.addEventListener('click', async () => {
            try { await copyText(info.source.text, true); notify(messages.sourceCopied); }
            catch { notify(messages.snippetCopyFailed); }
          });

          const head = domEl('div', { class: 'source-nb-block-head' },
            domEl('span', { class: 'source-nb-block-meta' },
              domEl('span', {}, messages.sourceFullCodeLabel),
              domEl('span', { class: 'source-nb-pill source-nb-pill--ro' }, messages.sourceReadOnlyBadge),
              domEl('span', { class: 'source-nb-pill' }, formatMessage(messages.sourceLineCount, info.lines.length)),
            ),
            buildBlockOrderActions(block, idx, blocks.length, [collapseBtn, copyBtn]),
          );
          const selBar = domEl('div', {
            class: 'source-nb-selbar',
            'data-source-selbar': 'true',
            'data-selecting': 'false',
            ...(block.collapsed ? { hidden: '' } : {}),
          });
          const body = buildReadOnlyCodeBody(info, info.first, info.last, true);
          if (block.collapsed) body.classList.add('is-collapsed');
          frag.appendChild(domEl('section', {
            class: 'source-nb-block source-nb-block--source',
            'data-nb-block': block.id,
            'data-nb-kind': 'source',
          }, head, selBar, body));
        }
      });

      // Bottom quick-insert slot unless the trailing block is already an empty note.
      const lastBlock = blocks[blocks.length - 1];
      if (!(lastBlock?.kind === 'note' && lastBlock.text.trim().length === 0)) {
        const bottomSlot = domEl('button', {
          type: 'button',
          class: 'source-nb-slot',
          'data-nb-add-bottom': 'true',
        }, messages.sourceAddNoteBelow);
        bottomSlot.addEventListener('click', () => insertNoteAt(blocks.length));
        frag.appendChild(bottomSlot);
      }

      const prevSameSource = canvasEl.dataset.renderedSource === current.id;
      const prevCanvasScroll = prevSameSource ? canvasEl.scrollTop : 0;
      const prevCodeBody = prevSameSource ? canvasEl.querySelector('[data-source-code-body]') : null;
      const prevCodeScrollTop = prevCodeBody ? prevCodeBody.scrollTop : 0;
      const prevCodeScrollLeft = prevCodeBody?.querySelector('pre')?.scrollLeft || 0;

      canvasEl.dataset.renderedSource = current.id;
      canvasEl.replaceChildren(frag);
      canvasEl.querySelectorAll('.source-nb-textarea').forEach(autoResizeTextarea);
      if (prevSameSource) {
        const nextCodeBody = canvasEl.querySelector('[data-source-code-body]');
        if (nextCodeBody) {
          nextCodeBody.scrollTop = prevCodeScrollTop;
          const nextPre = nextCodeBody.querySelector('pre');
          if (nextPre) nextPre.scrollLeft = prevCodeScrollLeft;
        }
        canvasEl.scrollTop = prevCanvasScroll;
      }
      syncSelectionUI();
      updateStatusAndToolbar();

      if (focusEl) {
        focusEl.focus();
        focusEl.scrollIntoView({ block: 'nearest' });
      }
    }

    function exportSourceMarkdown(id) {
      const info = sourceLinesFor(id);
      if (!info) return '';
      const nodeEntry = nodeBySource.get(id);
      const title = nodeEntry?.label || info.source.title || info.source.path || id;
      const loc = `${info.source.path}${info.source.lines ? `:${info.source.lines.join('–')}` : ''}${info.source.revision ? ` @ ${String(info.source.revision).slice(0, 7)}` : ''}`;
      const lang = fenceLangFor(info.source.path);
      const blocks = Object.hasOwn(notebooks, id) ? notebooks[id].blocks : defaultBlocks();
      const parts = [`## ${title} (\`${loc}\`)`];
      let emittedBody = false;
      for (const block of blocks) {
        if (block.kind === 'note' && block.text.trim()) {
          parts.push(block.text.trim());
          emittedBody = true;
        } else if (block.kind === 'quote') {
          const rangeLabel = formatRange(block.startLine, block.endLine);
          const snippet = info.lines.slice(block.startLine - info.first, block.endLine - info.first + 1).join('\n');
          parts.push(`> \`${info.source.path}:${rangeLabel}\`\n\n\`\`\`${lang}\n${snippet}\n\`\`\``);
          emittedBody = true;
        }
      }
      if (!emittedBody) {
        parts.push(`\`\`\`${lang}\n${info.source.text}\n\`\`\``);
      }
      return parts.join('\n\n');
    }

    function exportAllMarkdown() {
      const ids = notedSourceIds();
      if (!ids.length) return '';
      return ids.map(exportSourceMarkdown).filter(Boolean).join('\n\n---\n\n');
    }

    addNoteBtn.addEventListener('click', () => {
      if (!current?.hasCode) return;
      const blocks = ensureBlocks(current.id);
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'note' && !last.text.trim()) {
        const existingTa = canvasEl.querySelector(`[data-nb-note-input="${CSS.escape(last.id)}"]`);
        if (existingTa) { existingTa.focus(); existingTa.scrollIntoView({ block: 'nearest' }); return; }
      }
      insertNoteAt(blocks.length);
    });

    copyMdBtn.addEventListener('click', async () => {
      if (!current?.hasCode) return;
      try {
        await copyText(exportSourceMarkdown(current.id), true);
        notify(messages.sourceCopied);
      } catch {
        notify(messages.snippetCopyFailed);
      }
    });

    exportAllBtn.addEventListener('click', async () => {
      const md = exportAllMarkdown();
      if (!md) { notify(messages.sourceNoNotes); return; }
      try {
        await copyText(md, true);
        notify(messages.sourceCopied);
      } catch {
        notify(messages.snippetCopyFailed);
      }
    });

    clearBtn.addEventListener('click', () => {
      if (!current?.hasCode) return;
      delete notebooks[current.id];
      selection = null;
      persistNotebooks();
      renderNotebook();
      updateBadgesAndTabs();
      notify(messages.sourceNotesCleared);
    });

    function updateNodeNav() {
      const list = current?.diagramId ? diagramEntries.get(current.diagramId) : null;
      if (!list || list.length < 2 || !current?.nodeId) {
        nodeNavEl.hidden = true;
        return;
      }
      const idx = list.findIndex(entry => entry.nodeId === current.nodeId);
      if (idx < 0) {
        nodeNavEl.hidden = true;
        return;
      }
      navPosEl.textContent = `${idx + 1} / ${list.length}`;
      prevNodeBtn.disabled = idx === 0;
      nextNodeBtn.disabled = idx === list.length - 1;
      nodeNavEl.hidden = false;
    }

    function stepNode(delta) {
      const list = current?.diagramId ? diagramEntries.get(current.diagramId) : null;
      if (!list || !current?.nodeId) return;
      const idx = list.findIndex(entry => entry.nodeId === current.nodeId);
      const next = list[idx + delta];
      if (!next) return;
      show(next.node, next.sourceId, next.blockId, {
        pin: true,
        diagramId: next.diagramId,
        nodeId: next.nodeId,
        nodeLabel: next.label,
      });
      next.node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    prevNodeBtn.addEventListener('click', () => stepNode(-1));
    nextNodeBtn.addEventListener('click', () => stepNode(1));

    if (mastheadToggle) {
      mastheadToggle.addEventListener('click', () => {
        if (!card.hidden && pinned) {
          closeDrawer(false);
          return;
        }
        const firstNotedId = notedSourceIds()[0];
        const entry = (firstNotedId && nodeBySource.get(firstNotedId)) || allNodeEntries.find(e => e.sourceId);
        if (entry) {
          show(entry.node, entry.sourceId, entry.blockId, {
            pin: true,
            diagramId: entry.diagramId,
            nodeId: entry.nodeId,
            nodeLabel: entry.label,
          });
        } else if (firstNotedId) {
          show(mastheadToggle, firstNotedId, '', { pin: true });
        }
      });
    }

    openViewerBtn.addEventListener('click', () => {
      if (!current?.diagramId || !current?.nodeId || !ctx.openViewer) return;
      ctx.openViewer(current.diagramId, `focus=${encodeURIComponent(current.nodeId)}`, opener || card);
    });

    const show = (link, id = decodeURIComponent(link.getAttribute('href').slice('#source-'.length)), blockId = '', options = {}) => {
      const content = blockId && byId(blockId);
      const source = sourceLookup(id);
      if (!Object.keys(source).length && !content) return;
      clearTimeout(hideTimer);
      opener = link;
      if (options.pin) pinned = true;
      updatePinnedUI();

      const host = (() => { try { return new URL(source.url).host.replace(/^www\./, ''); } catch { return ''; } })();
      const where = source.path ? `${source.path}${source.lines ? `:${source.lines.join('–')}` : ''}` : host || (content ? source.title || '' : '');
      const kind = source.path ? 'code' : source.url ? 'web' : 'note';
      for (const svg of icon.children) svg.toggleAttribute('hidden', svg.dataset.sourceKind !== kind);
      icon.dataset.kind = kind;
      const nodeLabel = options.nodeLabel || link.getAttribute?.('data-node-label') || '';
      const title = nodeLabel || (content ? content.closest('.panel')?.querySelector('h2')?.textContent : '') || source.title || source.path || id;
      sourceTitle.textContent = title || '';
      showText(locationEl, where);
      const number = link.matches?.('.cite a') ? link.textContent.trim() : '';
      showText(citationEl, /^\d+$/.test(number) ? number : '');
      context.hidden = !content;
      context.textContent = content ? (content.innerText || content.textContent).trim() : '';

      const hasCode = Boolean(source.path && typeof source.text === 'string');
      const first = source.lines?.[0] || 1;
      const diagramId = options.diagramId || link.closest?.('.block-diagram')?.id || '';
      const nodeId = options.nodeId || link.dataset?.nodeId || '';
      const changed = current?.id !== id || current?.nodeId !== nodeId;
      current = { id, blockId, diagramId, nodeId, nodeLabel, first, source, hasCode };
      if (changed) selection = null;

      showText(noteEl, !source.path && source.text);
      if (!source.path && source.method) {
        noteEl.hidden = false;
        noteEl.append(domEl('span', {}, source.method));
      }

      const rawUrl = typeof source.url === 'string' ? source.url : '';
      const isWebUrl = /^https?:/i.test(rawUrl);
      const isRelativeSafe = allowRelative && !isWebUrl && /^(?:\.\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:html|md|svg)(?:#[A-Za-z0-9._-]+)?$/.test(rawUrl) && (() => { let d = 0; for (const s of rawUrl.split('#')[0].split('/')) { if (s === '.') continue; if (s === '..') { if (--d < 0) return false; } else d++; } return d > 0; })();
      const safeUrl = isWebUrl || isRelativeSafe ? rawUrl : '';
      if (content) paragraphLink.href = `#${encodeURIComponent(blockId)}`;
      if (safeUrl) {
        websiteLink.href = safeUrl;
        if (isWebUrl) { websiteLink.target = '_blank'; websiteLink.rel = 'noopener noreferrer'; }
        else { websiteLink.removeAttribute('target'); websiteLink.removeAttribute('rel'); }
      }
      if (source.revision) pinBadge.firstElementChild.textContent = String(source.revision).slice(0, 7);
      const canOpenViewer = Boolean(diagramId && nodeId && ctx.openViewer);
      openViewerBtn.hidden = !canOpenViewer;
      const footerItems = [
        content && paragraphLink,
        source.revision && pinBadge,
        canOpenViewer && openViewerBtn,
        safeUrl && websiteLink,
      ].filter(Boolean);
      footer.replaceChildren(...footerItems);
      footer.hidden = !footerItems.length;

      setActiveNode(nodeId && link.matches?.('[data-node-id]') ? link : null);
      updateNodeNav();
      card.hidden = false;
      renderNotebook();
      card.scrollTop = 0;
      canvasEl.scrollTop = 0;
      updateBadgesAndTabs();
    };

    all('.cite a[href^="#source-"]').forEach(link => {
      hoverFocus(
        link,
        () => { if (!suppressFocusOpen && (!pinned || card.hidden)) show(link); },
        scheduleHide,
      );
      link.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        show(link, undefined, '', { pin: true });
      });
    });

    for (const entry of allNodeEntries) {
      const { node, nodeId, label, sourceId, blockId, diagramId } = entry;
      node.classList.add('has-source');
      if (sourceId) {
        node.dataset.hasSourceCode = 'true';
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'button');
        node.setAttribute('aria-label', label);
      }
      if (blockId) {
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'button');
        node.setAttribute('aria-label', label);
        node.setAttribute('aria-describedby', blockId);
      }
      hoverFocus(
        node,
        () => {
          if (!suppressFocusOpen && (!pinned || card.hidden)) {
            show(node, sourceId || '', blockId, { diagramId, nodeId, nodeLabel: label });
          }
        },
        scheduleHide,
      );
      if (sourceId) {
        node.addEventListener('click', event => {
          if (event.shiftKey || event.altKey) return;
          event.stopPropagation();
          show(node, sourceId, blockId, { pin: true, diagramId, nodeId, nodeLabel: label });
        });
        node.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            show(node, sourceId, blockId, { pin: true, diagramId, nodeId, nodeLabel: label });
          }
        });
      } else if (blockId) {
        node.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          }
        });
      }
    }

    document.addEventListener('keydown', event => {
      if (card.hidden) return;
      if (event.key === 'Escape') {
        const restore = card.contains(document.activeElement) || event.target === opener;
        closeDrawer(restore);
      } else if (event.key === 'Tab' && !pinned && opener) {
        const links = all('a[href]', card);
        if (!event.shiftKey && event.target === opener && links.length) {
          event.preventDefault();
          links[0].focus();
        } else if (event.shiftKey && event.target === links[0]) {
          event.preventDefault();
          suppressFocusOpen = true;
          try { opener.focus(); } finally { suppressFocusOpen = false; }
        } else if (!event.shiftKey && event.target === links.at(-1)) {
          suppressFocusOpen = true;
          try { opener.focus(); } finally { suppressFocusOpen = false; }
          card.hidden = true;
          clearActiveNode();
          updateBadgesAndTabs();
        }
      }
    });

    window.addEventListener('storage', event => {
      if (event.key !== storageKey && event.key !== null) return;
      const stored = readStorageNotes();
      if (stored !== null) {
        notebooks = stored;
        if (!card.hidden) renderNotebook();
        updateBadgesAndTabs();
      }
    });

    updatePinnedUI();
    updateBadgesAndTabs();

    publicApi.sourceDrawer = {
      open(sourceId, opts = {}) {
        const entry = opts.nodeId
          ? allNodeEntries.find(e => e.nodeId === opts.nodeId && (!opts.diagramId || e.diagramId === opts.diagramId))
          : nodeBySource.get(sourceId);
        const anchor = entry?.node || document.querySelector(`.cite a[href="#source-${CSS.escape(sourceId)}"]`) || card;
        show(anchor, sourceId, entry?.blockId || '', {
          pin: opts.pin !== false,
          diagramId: entry?.diagramId || opts.diagramId || '',
          nodeId: entry?.nodeId || opts.nodeId || '',
          nodeLabel: entry?.label || opts.nodeLabel || '',
        });
      },
      close: () => closeDrawer(false),
      getNotes: () => Object.fromEntries(
        notedSourceIds().map(id => [id, { blocks: compactForPersistence(notebooks[id].blocks).map(b => ({ ...b })) }]),
      ),
      setBlocks(sourceId, rawBlocks) {
        const clean = sanitizeBlocks(sourceId, rawBlocks);
        if (!clean) return;
        const persisted = compactForPersistence(clean);
        if (persisted) notebooks[sourceId] = { blocks: persisted };
        else delete notebooks[sourceId];
        persistNotebooks();
        if (current?.id === sourceId && !card.hidden) renderNotebook();
        updateBadgesAndTabs();
      },
      exportMarkdown: sourceId => (sourceId ? exportSourceMarkdown(sourceId) : exportAllMarkdown()),
      clear(sourceId) {
        if (!sourceId) notebooks = Object.create(null);
        else delete notebooks[sourceId];
        selection = null;
        persistNotebooks();
        if (!card.hidden) renderNotebook();
        updateBadgesAndTabs();
      },
    };
  }

  setupSourceDrawer();
});
