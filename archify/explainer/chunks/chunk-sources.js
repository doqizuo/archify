window.__archifyRegisterChunk('sources', ctx => {
  const {root, prepared, byId, all, focus, showText, hoverFocus, domEl, notify, copyText, messages, formatMessage, publicApi} = ctx;
  const allowRelative = prepared.document?.meta?.allow_relative_links === true;
  const LINE_HEIGHT = 21;
  const PAD_TOP = 10;

  const KEYWORDS = new Set([
    'export', 'import', 'from', 'function', 'const', 'let', 'var', 'if', 'else',
    'for', 'of', 'in', 'while', 'return', 'try', 'catch', 'finally', 'throw',
    'new', 'typeof', 'instanceof', 'continue', 'break', 'switch', 'case', 'default',
    'async', 'await', 'class', 'extends', 'def', 'fn', 'pub', 'struct', 'impl',
    'func', 'package', 'type', 'interface', 'true', 'false', 'null', 'undefined', 'None',
  ]);

  function commentPrefixFor(filePath = '') {
    return /\.(?:py|sh|bash|zsh|ya?ml|rb|toml|ini|conf|env|r)$/i.test(filePath) ? '# ' : '// ';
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

  function highlightBlock(text, hashComment = false) {
    const html = text.split('\n').map(line => highlightLine(line, hashComment)).join('\n');
    return text.endsWith('\n') ? `${html} ` : html;
  }

  function computeLineDiff(origLines, curLines) {
    const m = origLines.length;
    const n = curLines.length;
    const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = origLines[i] === curLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ops = [];
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (origLines[i] === curLines[j]) { ops.push({ kind: 'eq', origIdx: i, curIdx: j, text: curLines[j] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ kind: 'del', origIdx: i, curIdx: -1, text: origLines[i] }); i++; }
      else { ops.push({ kind: 'add', origIdx: -1, curIdx: j, text: curLines[j] }); j++; }
    }
    while (i < m) { ops.push({ kind: 'del', origIdx: i, curIdx: -1, text: origLines[i] }); i++; }
    while (j < n) { ops.push({ kind: 'add', origIdx: -1, curIdx: j, text: curLines[j] }); j++; }
    return ops;
  }

  function setupSourceDrawer() {
    const card = document.querySelector('.source-card');
    if (!card) return;
    const sources = prepared.preparedSources?.sources || {};
    const docSources = prepared.document?.sources || [];

    const tabsEl = card.querySelector('[data-source-ide-tabs]');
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

    const toolbar = card.querySelector('[data-source-ide-toolbar]');
    const commentBtn = card.querySelector('[data-source-comment]');
    const diffBtn = card.querySelector('[data-source-diff]');
    const resetBtn = card.querySelector('[data-source-reset]');
    const copyBtn = card.querySelector('[data-source-copy]');

    const context = card.querySelector('.source-content');
    const ideShell = card.querySelector('[data-source-ide-shell]');
    const gutterEl = card.querySelector('[data-source-ide-gutter]');
    const gutterInner = gutterEl.querySelector('[data-source-ide-gutter-inner]') || gutterEl;
    const activeLineEl = card.querySelector('[data-source-ide-active-line]');
    const highlightPre = card.querySelector('pre.source-ide-highlight');
    const codeEl = highlightPre.firstElementChild;
    const textarea = card.querySelector('[data-source-ide-textarea]');
    const diffEl = card.querySelector('[data-source-ide-diff]');
    const noteEl = card.querySelector('[data-source-fallback-note]');

    const statusEl = card.querySelector('[data-source-ide-status]');
    const cursorEl = card.querySelector('[data-source-cursor]');
    const lineCountEl = card.querySelector('[data-source-line-count]');
    const dirtyEl = card.querySelector('[data-source-dirty]');

    const footer = card.querySelector('footer');
    const paragraphLink = footer.querySelector('[data-source-link="paragraph"]');
    const pinBadge = footer.querySelector('[data-source-link="pin"]');
    const openViewerBtn = footer.querySelector('[data-source-open-viewer]');
    const websiteLink = footer.querySelector('[data-source-link="website"]');

    const mastheadToggle = document.querySelector('[data-source-edits-toggle]');
    const mastheadCountEl = mastheadToggle?.querySelector('[data-source-edit-count]');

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
    const storageKey = `archify-source-edits:v1:${JSON.stringify([artifactId, pageAddress()])}`;

    // Index source-bound diagram nodes so we can show VS Code file tabs, step between nodes, and highlight edited nodes.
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
    const originalTextFor = id => {
      const src = sourceLookup(id);
      return src.path && typeof src.text === 'string' ? src.text : '';
    };

    // Load embedded seed edits (if any) and localStorage edits.
    let edits = Object.create(null);
    function sanitizeEdits(raw) {
      const clean = Object.create(null);
      if (!raw || typeof raw !== 'object') return clean;
      for (const [id, text] of Object.entries(raw)) {
        const orig = originalTextFor(id);
        if (orig && typeof text === 'string' && text !== orig) clean[id] = text;
      }
      return clean;
    }
    function loadEmbeddedEdits() {
      const el = byId('archify-source-edits');
      if (!el) return Object.create(null);
      try {
        const parsed = JSON.parse(el.textContent || '{}');
        return sanitizeEdits(parsed?.edits || parsed);
      } catch {
        return Object.create(null);
      }
    }
    function readStorageEdits() {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw === null) return null;
        const parsed = JSON.parse(raw);
        return sanitizeEdits(parsed?.edits || parsed);
      } catch {
        return null;
      }
    }
    function persistEdits() {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ version: 1, artifactId, edits }));
      } catch {}
    }
    const storedEdits = readStorageEdits();
    edits = storedEdits !== null ? storedEdits : loadEmbeddedEdits();

    const currentTextFor = id => (Object.hasOwn(edits, id) ? edits[id] : originalTextFor(id));
    const isModified = id => Boolean(id && Object.hasOwn(edits, id) && edits[id] !== originalTextFor(id));

    // Drawer runtime state.
    let hideTimer;
    let opener = null;
    let pinned = false;
    let diffMode = false;
    let current = null; // { id, blockId, diagramId, nodeId, nodeLabel, first, source, hasCode }
    let activeNodeEl = null;
    let suppressFocusOpen = false;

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

    function updateBadgesAndTabs() {
      const editedIds = Object.keys(edits);
      const count = editedIds.length;
      if (mastheadCountEl) mastheadCountEl.textContent = String(count);
      if (mastheadToggle) {
        mastheadToggle.hidden = count === 0;
        mastheadToggle.setAttribute('aria-expanded', String(!card.hidden));
      }
      for (const entry of allNodeEntries) {
        const mod = Boolean(entry.sourceId && isModified(entry.sourceId));
        entry.node.classList.toggle('has-source-edits', mod);
        if (mod) entry.node.dataset.sourceModified = 'true';
        else delete entry.node.dataset.sourceModified;
      }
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
        const mod = isModified(entry.sourceId);
        const kids = [domEl('span', {}, fileShort)];
        if (mod) kids.push(domEl('span', { class: 'source-ide-tab-dot', 'aria-hidden': 'true' }));
        const btn = domEl('button', {
          type: 'button',
          role: 'tab',
          class: 'source-ide-tab',
          'aria-selected': String(active),
          'data-ide-tab-node': entry.nodeId,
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
      diffMode = false;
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

    let scrollSyncRaf = 0;
    function scheduleScrollSync() {
      if (scrollSyncRaf) return;
      scrollSyncRaf = requestAnimationFrame(() => {
        scrollSyncRaf = 0;
        if (!card.hidden && current?.hasCode && !diffMode) syncScroll();
      });
    }

    function getCursorPos() {
      const pos = (textarea.selectionDirection === 'backward' ? textarea.selectionStart : textarea.selectionEnd) || 0;
      const rows = textarea.value.slice(0, pos).split('\n');
      return { rowIdx: rows.length - 1, col: rows[rows.length - 1].length + 1 };
    }

    function updateCursorUI() {
      if (!current?.hasCode) return;
      const { rowIdx, col } = getCursorPos();
      cursorEl.textContent = formatMessage(messages.sourceCursor, current.first + rowIdx, col);
      activeLineEl.style.transform = `translateY(${PAD_TOP + rowIdx * LINE_HEIGHT - textarea.scrollTop}px)`;
      const children = gutterInner.children;
      for (let i = 0; i < children.length; i++) {
        children[i].dataset.active = String(i === rowIdx);
      }
    }

    function syncScroll() {
      const scrollTop = textarea.scrollTop;
      const scrollLeft = textarea.scrollLeft;
      const vBar = Math.max(0, textarea.offsetWidth - textarea.clientWidth);
      const hBar = Math.max(0, textarea.offsetHeight - textarea.clientHeight);
      highlightPre.style.right = `${vBar}px`;
      highlightPre.style.bottom = `${hBar}px`;
      activeLineEl.style.right = `${vBar}px`;
      gutterEl.style.setProperty('--source-ide-hbar', `${hBar}px`);
      codeEl.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
      gutterInner.style.transform = `translateY(${-scrollTop}px)`;
      updateCursorUI();
    }

    function renderEditor(resetValue = false) {
      if (!current?.hasCode) {
        toolbar.hidden = true;
        ideShell.hidden = true;
        diffEl.hidden = true;
        statusEl.hidden = true;
        codeEl.replaceChildren();
        return;
      }
      const { id, first, source } = current;
      const origText = originalTextFor(id);
      const curText = currentTextFor(id);
      const mod = curText !== origText;
      const hashComment = commentPrefixFor(source.path) === '# ';

      if (resetValue && textarea.value !== curText) textarea.value = curText;

      toolbar.hidden = false;
      statusEl.hidden = false;
      commentBtn.textContent = commentPrefixFor(source.path) === '# '
        ? messages.sourceCommentLine.replace('//', '#')
        : messages.sourceCommentLine;
      commentBtn.disabled = diffMode;
      diffBtn.setAttribute('aria-pressed', String(diffMode));
      resetBtn.disabled = !mod;

      ideShell.hidden = diffMode;
      diffEl.hidden = !diffMode;

      const origLines = origText.split('\n');
      const curLines = curText.split('\n');
      const diffOps = mod ? computeLineDiff(origLines, curLines) : null;

      lineCountEl.textContent = formatMessage(messages.sourceLineCount, curLines.length);
      if (mod) {
        const added = diffOps.filter(o => o.kind === 'add').length;
        const removed = diffOps.filter(o => o.kind === 'del').length;
        dirtyEl.textContent = formatMessage(messages.sourceModified, added, removed);
        dirtyEl.dataset.modified = 'true';
      } else {
        dirtyEl.textContent = messages.sourceUnmodified;
        dirtyEl.dataset.modified = 'false';
      }

      // Always keep highlighted <pre><code> updated (even in diff mode, preserves textContent contract).
      codeEl.innerHTML = highlightBlock(curText, hashComment);

      if (diffMode) {
        renderDiff(diffOps, origLines, first, hashComment);
        return;
      }

      const lineMarkers = new Map();
      if (diffOps) {
        for (let k = 0; k < diffOps.length; k++) {
          const op = diffOps[k];
          if (op.kind === 'add') {
            lineMarkers.set(op.curIdx, k > 0 && diffOps[k - 1].kind === 'del' ? 'changed' : 'added');
          }
        }
      }
      const { rowIdx } = getCursorPos();
      const frag = document.createDocumentFragment();
      for (let i = 0; i < curLines.length; i++) {
        const attrs = { class: 'source-ide-gutter-line', 'data-active': String(i === rowIdx) };
        const mark = lineMarkers.get(i);
        if (mark) attrs['data-diff'] = mark;
        frag.appendChild(domEl('div', attrs, String(first + i)));
      }
      gutterInner.replaceChildren(frag);
      syncScroll();
    }

    function renderDiff(diffOps, origLines, first, hashComment) {
      if (!diffOps || !diffOps.some(o => o.kind !== 'eq')) {
        diffEl.replaceChildren(domEl('p', { class: 'source-diff-empty' }, messages.sourceNoDiff));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const op of diffOps) {
        const row = domEl('div', { class: 'source-diff-row', 'data-kind': op.kind },
          domEl('span', { class: 'source-diff-num' }, op.origIdx >= 0 ? String(first + op.origIdx) : ''),
          domEl('span', { class: 'source-diff-num' }, op.curIdx >= 0 ? String(first + op.curIdx) : ''),
          domEl('span', { class: 'source-diff-sign' }, op.kind === 'add' ? '+' : op.kind === 'del' ? '−' : ' '),
        );
        const textSpan = domEl('span', { class: 'source-diff-text' });
        textSpan.innerHTML = highlightLine(op.text, hashComment) || ' ';
        row.appendChild(textSpan);
        frag.appendChild(row);
      }
      diffEl.replaceChildren(frag);
    }

    function handleCodeInput() {
      if (!current?.hasCode) return;
      pinned = true;
      updatePinnedUI();
      const id = current.id;
      const orig = originalTextFor(id);
      if (textarea.value === orig) delete edits[id];
      else edits[id] = textarea.value;
      persistEdits();
      renderEditor(false);
      scheduleScrollSync();
      updateBadgesAndTabs();
    }

    function replaceRange(start, end, replacement, nextStart, nextEnd) {
      textarea.focus();
      textarea.setSelectionRange(start, end);
      let ok = false;
      try { ok = document.execCommand('insertText', false, replacement); } catch { ok = false; }
      if (!ok) textarea.setRangeText(replacement, start, end, 'end');
      textarea.setSelectionRange(nextStart, nextEnd);
      handleCodeInput();
    }

    function toggleComment() {
      if (!current?.hasCode || diffMode) return;
      const prefix = commentPrefixFor(current.source?.path);
      const token = prefix.trim();
      const re = new RegExp(`^(\\s*)${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s?(.*)$`);
      const val = textarea.value;
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;
      const blockStart = val.lastIndexOf('\n', selStart - 1) + 1;
      let blockEnd = val.indexOf('\n', selEnd);
      if (blockEnd === -1) blockEnd = val.length;
      if (selEnd > selStart && val[selEnd - 1] === '\n') blockEnd = selEnd - 1;
      const lines = val.slice(blockStart, blockEnd).split('\n');
      const nonEmpty = lines.filter(l => l.trim().length > 0);
      const allCommented = nonEmpty.length > 0 && nonEmpty.every(l => re.test(l));
      let dFirst = 0, dTotal = 0;
      const updated = lines.map((line, idx) => {
        if (allCommented) {
          const m = line.match(re);
          if (!m) return line;
          const cut = line.length - (m[1].length + m[2].length);
          if (idx === 0) dFirst = -cut;
          dTotal -= cut;
          return m[1] + m[2];
        }
        const m = line.match(/^(\s*)(.*)$/);
        if (idx === 0) dFirst = prefix.length;
        dTotal += prefix.length;
        return m[1] + prefix + m[2];
      }).join('\n');
      const nextStart = Math.max(blockStart, selStart + dFirst);
      const nextEnd = Math.max(nextStart, selEnd + dTotal);
      replaceRange(blockStart, blockEnd, updated, nextStart, nextEnd);
    }

    function handleIndent(outdent) {
      const val = textarea.value;
      const selStart = textarea.selectionStart;
      const selEnd = textarea.selectionEnd;
      if (!outdent && selStart === selEnd) {
        replaceRange(selStart, selEnd, '  ', selStart + 2, selStart + 2);
        return;
      }
      const blockStart = val.lastIndexOf('\n', selStart - 1) + 1;
      let blockEnd = val.indexOf('\n', selEnd);
      if (blockEnd === -1) blockEnd = val.length;
      if (selEnd > selStart && val[selEnd - 1] === '\n') blockEnd = selEnd - 1;
      const lines = val.slice(blockStart, blockEnd).split('\n');
      let dFirst = 0, dTotal = 0;
      const updated = lines.map((line, idx) => {
        if (outdent) {
          const m = line.match(/^( {1,2}|\t)/);
          if (!m) return line;
          const cut = m[1].length;
          if (idx === 0) dFirst = -cut;
          dTotal -= cut;
          return line.slice(cut);
        }
        if (idx === 0) dFirst = 2;
        dTotal += 2;
        return '  ' + line;
      }).join('\n');
      const nextStart = Math.max(blockStart, selStart + dFirst);
      const nextEnd = Math.max(nextStart, selEnd + dTotal);
      replaceRange(blockStart, blockEnd, updated, nextStart, nextEnd);
    }

    textarea.addEventListener('input', handleCodeInput);
    textarea.addEventListener('scroll', syncScroll);
    textarea.addEventListener('click', syncScroll);
    textarea.addEventListener('keyup', syncScroll);
    textarea.addEventListener('compositionupdate', scheduleScrollSync);
    textarea.addEventListener('compositionend', scheduleScrollSync);
    document.addEventListener('selectionchange', () => {
      if (!card.hidden && !diffMode && document.activeElement === textarea) syncScroll();
    });
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        if (!card.hidden && current?.hasCode && !diffMode) syncScroll();
      }).observe(textarea);
    }
    textarea.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if ((event.ctrlKey || event.metaKey) && event.key === '/') {
        event.preventDefault();
        toggleComment();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        persistEdits();
        notify(messages.sourceSaved);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        handleIndent(event.shiftKey);
      } else if (event.key === 'Enter') {
        const pos = textarea.selectionStart;
        const lineStart = textarea.value.lastIndexOf('\n', pos - 1) + 1;
        const m = textarea.value.slice(lineStart, pos).match(/^(\s*)/);
        const indent = m ? m[1] : '';
        if (indent) {
          event.preventDefault();
          replaceRange(pos, textarea.selectionEnd, `\n${indent}`, pos + 1 + indent.length, pos + 1 + indent.length);
        }
      }
    });

    commentBtn.addEventListener('click', toggleComment);
    diffBtn.addEventListener('click', () => {
      if (!current?.hasCode) return;
      pinned = true;
      updatePinnedUI();
      diffMode = !diffMode;
      renderEditor(false);
    });
    resetBtn.addEventListener('click', () => {
      if (!current?.hasCode || !isModified(current.id)) return;
      delete edits[current.id];
      persistEdits();
      diffMode = false;
      renderEditor(true);
      updateBadgesAndTabs();
      notify(messages.sourceResetDone);
    });
    copyBtn.addEventListener('click', async () => {
      if (!current?.hasCode) return;
      try {
        await copyText(currentTextFor(current.id), true);
        notify(messages.sourceCopied);
      } catch {
        notify(messages.snippetCopyFailed);
      }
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
        const firstEditedId = Object.keys(edits)[0];
        const entry = (firstEditedId && nodeBySource.get(firstEditedId)) || allNodeEntries.find(e => e.sourceId);
        if (entry) {
          show(entry.node, entry.sourceId, entry.blockId, {
            pin: true,
            diagramId: entry.diagramId,
            nodeId: entry.nodeId,
            nodeLabel: entry.label,
          });
        } else if (firstEditedId) {
          show(mastheadToggle, firstEditedId, '', { pin: true });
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
      if (changed) diffMode = false;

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
      renderEditor(true);
      card.hidden = false;
      card.scrollTop = 0;
      textarea.scrollTop = 0;
      textarea.scrollLeft = 0;
      syncScroll();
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
      const stored = readStorageEdits();
      if (stored !== null) {
        edits = stored;
        if (!card.hidden) renderEditor(true);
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
      getEdits: () => ({ ...edits }),
      setCode(sourceId, text) {
        const orig = originalTextFor(sourceId);
        if (!orig || typeof text !== 'string') return;
        if (text === orig) delete edits[sourceId];
        else edits[sourceId] = text;
        persistEdits();
        if (current?.id === sourceId && !card.hidden) renderEditor(true);
        updateBadgesAndTabs();
      },
      reset(sourceId) {
        if (!sourceId) edits = Object.create(null);
        else delete edits[sourceId];
        persistEdits();
        if (!card.hidden) renderEditor(true);
        updateBadgesAndTabs();
      },
    };
  }

  setupSourceDrawer();
});
