window.__archifyRegisterChunk('sources', ctx => {
  const {
    root, prepared, byId, all, showText, domEl, notify, copyText,
    messages, formatMessage, publicApi,
  } = ctx;

  const KEYWORDS = new Set([
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
    'default', 'def', 'defer', 'delete', 'do', 'elif', 'else', 'enum', 'except', 'export',
    'extends', 'false', 'finally', 'fn', 'for', 'from', 'func', 'function', 'go', 'if',
    'impl', 'import', 'in', 'instanceof', 'interface', 'lambda', 'let', 'match', 'mut',
    'new', 'nil', 'None', 'null', 'package', 'pass', 'private', 'protected', 'pub',
    'public', 'raise', 'return', 'select', 'self', 'static', 'struct', 'super', 'switch',
    'this', 'throw', 'trait', 'true', 'True', 'False', 'try', 'type', 'typeof', 'undefined',
    'use', 'val', 'var', 'void', 'while', 'with', 'yield',
  ]);

  const HASH_COMMENT_LANGS = new Set([
    'py', 'python', 'rb', 'ruby', 'sh', 'bash', 'zsh', 'shell', 'yml', 'yaml', 'toml', 'conf', 'dockerfile', 'makefile',
  ]);
  const SQL_COMMENT_LANGS = new Set(['sql', 'pgsql', 'mysql', 'sqlite', 'lua', 'haskell', 'hs']);

  function normalizeNewlines(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n');
  }

  function fenceLangFor(filePath) {
    const ext = String(filePath || '').split('.').at(-1)?.toLowerCase() || '';
    const map = {
      js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx',
      py: 'python', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin',
      rb: 'ruby', sh: 'bash', bash: 'bash', zsh: 'bash', yml: 'yaml',
      yaml: 'yaml', json: 'json', md: 'markdown', css: 'css', html: 'html',
      sql: 'sql', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp',
    };
    return map[ext] || '';
  }

  function fenceDelimiterFor(text) {
    const matches = String(text || '').match(/`{3,}/g);
    if (!matches) return '```';
    const maxLen = Math.max(...matches.map(m => m.length));
    return '`'.repeat(maxLen + 1);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isSafeHref(rawUrl, allowRelative = false) {
    const url = String(rawUrl || '').trim();
    if (!url) return false;
    if (/^(?:https?:|mailto:)/i.test(url)) return true;
    if (/^#[A-Za-z0-9._:-]+$/.test(url)) return true;
    if (allowRelative && /^(?:\.\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:html|md|svg)(?:#[A-Za-z0-9._-]+)?$/.test(url)) {
      let depth = 0;
      for (const seg of url.split('#')[0].split('/')) {
        if (seg === '.') continue;
        if (seg === '..') { if (--depth < 0) return false; }
        else depth++;
      }
      return depth > 0;
    }
    return false;
  }

  function highlightLine(line, lang = '') {
    const normLang = String(lang || '').trim().toLowerCase();
    const hashComment = HASH_COMMENT_LANGS.has(normLang);
    const sqlComment = SQL_COMMENT_LANGS.has(normLang);
    let out = '';
    let i = 0;
    const n = line.length;
    while (i < n) {
      const ch = line[i];
      if ((!hashComment && !sqlComment && ch === '/' && line[i + 1] === '/')
        || (hashComment && ch === '#')
        || (sqlComment && ch === '-' && line[i + 1] === '-')) {
        out += `<span class="source-tok-cmt">${escapeHtml(line.slice(i))}</span>`;
        break;
      }
      if (!hashComment && ch === '/' && line[i + 1] === '*') {
        const end = line.indexOf('*/', i + 2);
        const stop = end >= 0 ? end + 2 : n;
        out += `<span class="source-tok-cmt">${escapeHtml(line.slice(i, stop))}</span>`;
        i = stop;
        continue;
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
        while (j < n && /[0-9._xXa-fA-F]/.test(line[j])) j++;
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

  // Zero-dependency XSS-safe inline Markdown renderer.
  function renderInlineMarkdown(text, allowRelative = false) {
    const src = String(text || '');
    const tokens = [];
    const stash = html => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000T${idx}\u0000`;
    };

    // 1. Stash inline code spans first so formatting inside code is untouched.
    let work = src.replace(/(`+)([^\n]*?)\1/g, (_, _ticks, body) => (
      stash(`<code class="source-md-inline-code">${escapeHtml(body)}</code>`)
    ));

    // 2. Stash backslash escapes.
    work = work.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, (_, ch) => stash(escapeHtml(ch)));

    // 3. Stash Markdown links [label](url).
    work = work.replace(/\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"([^"\n]*)")?\)/g, (full, label, href, title) => {
      if (!isSafeHref(href, allowRelative)) return escapeHtml(full);
      const isExt = /^https?:/i.test(href);
      const attrs = [
        `class="source-md-link"`,
        `href="${escapeHtml(href)}"`,
        isExt ? 'target="_blank" rel="noopener noreferrer"' : '',
        title ? `title="${escapeHtml(title)}"` : '',
      ].filter(Boolean).join(' ');
      return stash(`<a ${attrs}>${renderInlineMarkdown(label, allowRelative)}</a>`);
    });

    // 4. Escape remaining raw HTML characters.
    work = escapeHtml(work);

    // 5. Bare https:// autolinks.
    work = work.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])/g, (_, lead, url) => (
      `${lead}${stash(`<a class="source-md-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)}`
    ));

    // 6. Emphasis & strikethrough.
    work = work.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    work = work.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    work = work.replace(/(^|[^A-Za-z0-9_])__([^_\n]+)__(?=[^A-Za-z0-9_]|$)/g, '$1<strong>$2</strong>');
    work = work.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    work = work.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    work = work.replace(/(^|[^A-Za-z0-9_])_([^_\n]+)_(?=[^A-Za-z0-9_]|$)/g, '$1<em>$2</em>');

    // 7. Restore stashed tokens (supporting nested stashes from links).
    let prev = '';
    while (work !== prev) {
      prev = work;
      work = work.replace(/\u0000T(\d+)\u0000/g, (_, i) => tokens[Number(i)] ?? '');
    }
    return work.replace(/\n/g, '<br>');
  }

  function isFenceOpen(line) {
    const m = /^(\s*)(`{3,}|~{3,})([^\n]*)$/.exec(line);
    if (!m) return null;
    if (m[2][0] === '`' && m[3].includes('`')) return null;
    return { char: m[2][0], len: m[2].length, lang: m[3].trim().split(/\s+/)[0] || '' };
  }

  function isFenceClose(line, char, len) {
    const re = new RegExp(`^\\s*${char === '`' ? '`' : '~'}{${len},}\\s*$`);
    return re.test(line);
  }

  function isHeading(line) {
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    return m ? { level: m[1].length, text: m[2].replace(/\s+#+\s*$/, '') } : null;
  }

  function isHr(line) {
    return /^\s*(?:-\s*-\s*-+|\*\s*\*\s*\*+|_\s*_\s*_+)\s*$/.test(line);
  }

  function isTableSep(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line) && line.includes('-');
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    const cells = [];
    let cur = '';
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
        cur += '|';
        i++;
      } else if (trimmed[i] === '|') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += trimmed[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function isListLine(line) {
    return /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/.exec(line);
  }

  function isQuoteLine(line) {
    return /^\s*>\s?/.test(line);
  }

  function isBlockStarter(lines, i) {
    const line = lines[i];
    if (!line.trim()) return true;
    if (isFenceOpen(line) || isHeading(line) || isHr(line) || isQuoteLine(line) || isListLine(line)) return true;
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) return true;
    return false;
  }

  // Exact line-preserving Markdown block parser: blocks.map(b => b.raw).join('\n') === md.
  function parseMarkdownBlocks(md) {
    const norm = normalizeNewlines(md);
    const lines = norm.split('\n');
    const blocks = [];
    let i = 0;
    const n = lines.length;

    while (i < n) {
      const line = lines[i];

      // 1. Blank separator line(s)
      if (!line.trim()) {
        const startLine = i;
        while (i < n && !lines[i].trim()) i++;
        blocks.push({ kind: 'blank', startLine, endLine: i - 1, raw: lines.slice(startLine, i).join('\n') });
        continue;
      }

      // 2. Fenced code block
      const fence = isFenceOpen(line);
      if (fence) {
        const startLine = i;
        i++;
        const codeLines = [];
        let closed = false;
        while (i < n) {
          if (isFenceClose(lines[i], fence.char, fence.len)) {
            closed = true;
            i++;
            break;
          }
          codeLines.push(lines[i]);
          i++;
        }
        blocks.push({
          kind: 'code',
          lang: fence.lang,
          code: codeLines.join('\n'),
          fenceChar: fence.char,
          fenceLen: fence.len,
          closed,
          startLine,
          endLine: i - 1,
          raw: lines.slice(startLine, i).join('\n'),
        });
        continue;
      }

      // 3. Heading
      const heading = isHeading(line);
      if (heading) {
        blocks.push({
          kind: 'heading',
          level: heading.level,
          text: heading.text,
          startLine: i,
          endLine: i,
          raw: line,
        });
        i++;
        continue;
      }

      // 4. Horizontal rule
      if (isHr(line)) {
        blocks.push({ kind: 'hr', startLine: i, endLine: i, raw: line });
        i++;
        continue;
      }

      // 5. Pipe table
      if (line.includes('|') && i + 1 < n && isTableSep(lines[i + 1])) {
        const startLine = i;
        const headers = splitTableRow(lines[i]);
        const alignments = splitTableRow(lines[i + 1]).map(cell => {
          const left = cell.startsWith(':');
          const right = cell.endsWith(':');
          if (left && right) return 'center';
          if (right) return 'right';
          return 'left';
        });
        i += 2;
        const rows = [];
        while (i < n && lines[i].trim() && lines[i].includes('|') && !isFenceOpen(lines[i])) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        blocks.push({
          kind: 'table',
          headers,
          alignments,
          rows,
          startLine,
          endLine: i - 1,
          raw: lines.slice(startLine, i).join('\n'),
        });
        continue;
      }

      // 6. Blockquote
      if (isQuoteLine(line)) {
        const startLine = i;
        const innerLines = [];
        while (i < n && isQuoteLine(lines[i])) {
          innerLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        blocks.push({
          kind: 'quote',
          inner: innerLines.join('\n'),
          startLine,
          endLine: i - 1,
          raw: lines.slice(startLine, i).join('\n'),
        });
        continue;
      }

      // 7. Unordered / Ordered / Task List
      if (isListLine(line)) {
        const startLine = i;
        const items = [];
        while (i < n) {
          const m = isListLine(lines[i]);
          if (m) {
            const indent = m[1].replace(/\t/g, '  ').length;
            const ordered = Boolean(m[3]);
            let body = m[4];
            let task = null;
            if (!ordered) {
              const tm = /^\[([ xX])\]\s+(.*)$/.exec(body);
              if (tm) {
                task = tm[1].toLowerCase() === 'x';
                body = tm[2];
              }
            }
            items.push({ indent, ordered, number: ordered ? Number(m[3]) : null, task, text: body, lineIndex: i });
            i++;
          } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) {
            items[items.length - 1].text += `\n${lines[i].trim()}`;
            i++;
          } else {
            break;
          }
        }
        blocks.push({
          kind: 'list',
          items,
          startLine,
          endLine: i - 1,
          raw: lines.slice(startLine, i).join('\n'),
        });
        continue;
      }

      // 8. Paragraph
      const startLine = i;
      i++;
      while (i < n && !isBlockStarter(lines, i)) i++;
      blocks.push({
        kind: 'paragraph',
        text: lines.slice(startLine, i).join('\n'),
        startLine,
        endLine: i - 1,
        raw: lines.slice(startLine, i).join('\n'),
      });
    }

    return blocks;
  }

  function autoResizeTextarea(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(24, ta.scrollHeight)}px`;
  }

  function safeFilename(base, fallback = 'note') {
    const cleaned = String(base || '')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    return `${cleaned || fallback}.md`;
  }

  function triggerBlobDownload(filename, text) {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = domEl('a', { href: url, download: filename, style: 'display:none' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Shared keyboard ergonomics for both Live Preview block textareas and full-doc Source textarea.
  function handleMarkdownKeydown(ev, ta, opts = {}) {
    const mod = ev.ctrlKey || ev.metaKey;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    if (mod && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      ev.stopPropagation();
      opts.onSave?.();
      return true;
    }
    if (mod && ev.key.toLowerCase() === 'e') {
      ev.preventDefault();
      ev.stopPropagation();
      opts.onToggleMode?.();
      return true;
    }
    if (mod && !ev.shiftKey && !ev.altKey) {
      const k = ev.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === '`') {
        ev.preventDefault();
        const wrap = k === 'b' ? '**' : k === 'i' ? '*' : '`';
        const selected = val.slice(start, end);
        ta.setRangeText(`${wrap}${selected}${wrap}`, start, end, 'select');
        if (!selected) ta.setSelectionRange(start + wrap.length, start + wrap.length);
        else ta.setSelectionRange(start + wrap.length, end + wrap.length);
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }
    }

    // Tab / Shift+Tab: 2-space indent/outdent (single line or multi-line selection).
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const lineEndIdx = val.indexOf('\n', end);
      const lineEnd = lineEndIdx < 0 ? val.length : lineEndIdx;
      const slice = val.slice(lineStart, lineEnd);
      if (ev.shiftKey) {
        let removedBeforeStart = 0;
        let totalRemoved = 0;
        const lines = slice.split('\n').map((ln, idx) => {
          const m = /^(?:  |\t)/.exec(ln);
          if (!m) return ln;
          const r = m[0].length;
          if (idx === 0) removedBeforeStart = Math.min(r, Math.max(0, start - lineStart));
          totalRemoved += r;
          return ln.slice(r);
        });
        ta.setRangeText(lines.join('\n'), lineStart, lineEnd, 'preserve');
        ta.setSelectionRange(Math.max(lineStart, start - removedBeforeStart), Math.max(lineStart, end - totalRemoved));
      } else if (start === end && !slice.includes('\n')) {
        ta.setRangeText('  ', start, end, 'end');
      } else {
        const lines = slice.split('\n');
        const indented = lines.map(ln => `  ${ln}`).join('\n');
        ta.setRangeText(indented, lineStart, lineEnd, 'preserve');
        ta.setSelectionRange(start + 2, end + lines.length * 2);
      }
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    // Enter: auto-continue list, task checkbox, or blockquote prefix; exit on empty marker.
    if (ev.key === 'Enter' && !ev.shiftKey && !mod && !ev.altKey && !ev.isComposing) {
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.slice(lineStart, start);
      const taskMatch = /^(\s*[-*+]\s+)\[[ xX]\]\s+(.*)$/.exec(currentLine);
      const ulMatch = !taskMatch && /^(\s*[-*+]\s+)(.*)$/.exec(currentLine);
      const olMatch = /^(\s*)(\d+)(\.\s+)(.*)$/.exec(currentLine);
      const quoteMatch = /^(\s*>\s?)(.*)$/.exec(currentLine);

      let prefix = '';
      let emptyItem = false;
      if (taskMatch) {
        emptyItem = !taskMatch[2].trim() && start === val.indexOf('\n', start) || (!taskMatch[2].trim() && (val.indexOf('\n', start) < 0 || val.slice(start, val.indexOf('\n', start)).trim() === ''));
        prefix = `${taskMatch[1]}[ ] `;
      } else if (ulMatch) {
        const restAfter = val.indexOf('\n', start) < 0 ? val.slice(start) : val.slice(start, val.indexOf('\n', start));
        emptyItem = !ulMatch[2].trim() && !restAfter.trim();
        prefix = ulMatch[1];
      } else if (olMatch) {
        const restAfter = val.indexOf('\n', start) < 0 ? val.slice(start) : val.slice(start, val.indexOf('\n', start));
        emptyItem = !olMatch[4].trim() && !restAfter.trim();
        prefix = `${olMatch[1]}${Number(olMatch[2]) + 1}${olMatch[3]}`;
      } else if (quoteMatch) {
        const restAfter = val.indexOf('\n', start) < 0 ? val.slice(start) : val.slice(start, val.indexOf('\n', start));
        emptyItem = !quoteMatch[2].trim() && !restAfter.trim();
        prefix = quoteMatch[1];
      }

      if (prefix) {
        ev.preventDefault();
        if (emptyItem) {
          ta.setRangeText('', lineStart, start, 'end');
        } else {
          ta.setRangeText(`\n${prefix}`, start, end, 'end');
        }
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }
    }

    return false;
  }

  function setupSourceDrawer() {
    const card = document.querySelector('.source-card');
    if (!card) return;
    const sources = prepared.preparedSources?.sources || {};
    const docSources = prepared.document?.sources || [];

    const topbar = card.querySelector('[data-source-drag-handle]');
    const tabsEl = card.querySelector('[data-source-md-tabs]');
    const nodeNavEl = card.querySelector('[data-source-node-nav]');
    const prevNodeBtn = card.querySelector('[data-source-nav="prev"]');
    const nextNodeBtn = card.querySelector('[data-source-nav="next"]');
    const navPosEl = card.querySelector('[data-source-nav-pos]');
    const maximizeBtn = card.querySelector('[data-source-maximize]');
    const closeBtn = card.querySelector('[data-source-close]');

    const header = card.querySelector('.source-drawer-header');
    const sourceTitle = header.querySelector('.source-head b');
    const locationEl = header.querySelector('.source-where');
    const citationEl = header.querySelector('.source-number');

    const toolbar = card.querySelector('[data-source-md-toolbar]');
    const modeButtons = all('[data-md-mode]', toolbar);
    const insertCodeBtn = toolbar.querySelector('[data-md-insert-code]');
    const lineNumbersBtn = toolbar.querySelector('[data-md-line-numbers]');
    const resetCodeBtn = toolbar.querySelector('[data-md-reset-code]');
    const importBtn = toolbar.querySelector('[data-md-import]');
    const fileInput = toolbar.querySelector('[data-md-file-input]');
    const localWrap = toolbar.querySelector('[data-md-local-wrap]');
    const localToggle = toolbar.querySelector('[data-md-local-toggle]');
    const localMenu = toolbar.querySelector('[data-md-local-menu]');
    const localOpenBtn = toolbar.querySelector('[data-md-local-open]');
    const localBindBtn = toolbar.querySelector('[data-md-local-bind]');
    const localSaveBtn = toolbar.querySelector('[data-md-local-save]');
    const localUnbindBtn = toolbar.querySelector('[data-md-local-unbind]');
    const downloadToggle = toolbar.querySelector('[data-md-download-toggle]');
    const downloadMenu = toolbar.querySelector('[data-md-download-menu]');
    const downloadCurrentBtn = toolbar.querySelector('[data-md-download="current"]');
    const downloadEditedBtn = toolbar.querySelector('[data-md-download="edited"]');
    const downloadAllBtn = toolbar.querySelector('[data-md-download="all"]');
    const copyMdBtn = toolbar.querySelector('[data-md-copy]');
    const resetAllBtn = toolbar.querySelector('[data-md-reset-all]');

    const context = card.querySelector('.source-content');
    const stageEl = card.querySelector('[data-source-md-stage]');
    const dropOverlay = card.querySelector('[data-source-md-drop]');
    const liveEl = card.querySelector('[data-source-md-live]');
    const sourceTa = card.querySelector('[data-source-md-source]');
    const previewEl = card.querySelector('[data-source-md-preview]');
    const noteEl = card.querySelector('[data-source-fallback-note]');

    const footer = card.querySelector('footer');
    const statusEl = footer.querySelector('[data-source-md-status]');
    const footerLinks = footer.querySelector('[data-source-footer-links]');
    const paragraphLink = footerLinks.querySelector('[data-source-link="paragraph"]');
    const pinBadge = footerLinks.querySelector('[data-source-link="pin"]');
    const openViewerBtn = footerLinks.querySelector('[data-source-open-viewer]');
    const websiteLink = footerLinks.querySelector('[data-source-link="website"]');

    const mastheadToggle = document.querySelector('[data-source-notes-toggle]');
    const mastheadCountEl = mastheadToggle?.querySelector('[data-source-note-count]');

    const allowRelative = prepared.allowRelativeSourceUrls === true;
    const hasFsAccess = () => typeof window.showSaveFilePicker === 'function' || typeof window.showOpenFilePicker === 'function';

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
    const docsStorageKey = `archify-source-md:v1:${JSON.stringify([artifactId, pageAddress()])}`;
    const prefsStorageKey = 'archify-source-md-prefs:v1';

    // Index source-bound diagram nodes so we can show file tabs, step between nodes, and indicate edited nodes.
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
    function allCodeSourceIds() {
      const ids = [];
      const seen = new Set();
      for (const entry of allNodeEntries) {
        if (entry.sourceId && !seen.has(entry.sourceId)) {
          const src = sourceLookup(entry.sourceId);
          if (src.path && typeof src.text === 'string') { seen.add(entry.sourceId); ids.push(entry.sourceId); }
        }
      }
      for (const [id, src] of Object.entries(sources)) {
        if (!seen.has(id) && src?.path && typeof src.text === 'string') { seen.add(id); ids.push(id); }
      }
      return ids;
    }

    function defaultMarkdownFor(source) {
      if (!source || !source.path || typeof source.text !== 'string') return '';
      const lang = fenceLangFor(source.path);
      const code = normalizeNewlines(source.text);
      const fence = fenceDelimiterFor(code);
      return `${fence}${lang}\n${code}\n${fence}\n\n`;
    }

    function isDocModified(id, text) {
      const src = sourceLookup(id);
      if (!src.path || typeof src.text !== 'string') return false;
      const def = defaultMarkdownFor(src);
      return normalizeNewlines(text).trimEnd() !== def.trimEnd();
    }

    function isCodeDifferentFromOriginal(id, text) {
      const src = sourceLookup(id);
      if (!src.path || typeof src.text !== 'string') return false;
      const blocks = parseMarkdownBlocks(text);
      const firstCode = blocks.find(b => b.kind === 'code');
      if (!firstCode) return true;
      return normalizeNewlines(firstCode.code) !== normalizeNewlines(src.text);
    }

    // Stored Markdown docs: { [sourceId]: markdownString }
    let docs = Object.create(null);
    function sanitizeDocs(raw) {
      const clean = Object.create(null);
      if (!raw || typeof raw !== 'object') return clean;
      for (const [id, text] of Object.entries(raw)) {
        if (typeof text !== 'string') continue;
        if (isDocModified(id, text)) clean[id] = normalizeNewlines(text);
      }
      return clean;
    }
    function readStorageDocs() {
      try {
        const raw = localStorage.getItem(docsStorageKey);
        if (raw === null) return null;
        const parsed = JSON.parse(raw);
        return sanitizeDocs(parsed?.docs || parsed);
      } catch {
        return null;
      }
    }
    function persistDocs() {
      const toStore = Object.create(null);
      for (const [id, text] of Object.entries(docs)) {
        if (isDocModified(id, text)) toStore[id] = text;
      }
      try {
        localStorage.setItem(docsStorageKey, JSON.stringify({ version: 1, artifactId, docs: toStore }));
      } catch {}
    }

    function readPrefs() {
      try {
        const parsed = JSON.parse(localStorage.getItem(prefsStorageKey) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        return {};
      }
    }
    function persistPrefs() {
      try {
        localStorage.setItem(prefsStorageKey, JSON.stringify({
          mode,
          showLineNumbers,
          geom: userGeom,
        }));
      } catch {}
    }

    const savedPrefs = readPrefs();
    let mode = ['live', 'source', 'split', 'reading'].includes(savedPrefs.mode) ? savedPrefs.mode : 'live';
    let showLineNumbers = savedPrefs.showLineNumbers !== false;
    let userGeom = (savedPrefs.geom && typeof savedPrefs.geom.width === 'number' && typeof savedPrefs.geom.height === 'number')
      ? { ...savedPrefs.geom } : null;
    let maximized = false;
    let preMaxGeom = null;

    docs = readStorageDocs() || Object.create(null);

    // Local File System Access API bindings (in-memory per session): sourceId -> { handle, name, dirty }
    const boundFiles = new Map();

    function getDocText(id) {
      if (!id) return '';
      if (Object.hasOwn(docs, id)) return docs[id];
      return defaultMarkdownFor(sourceLookup(id));
    }
    function editedSourceIds() {
      return Object.keys(docs).filter(id => isDocModified(id, docs[id]));
    }
    function hasEditedDoc(id) {
      return Boolean(id && Object.hasOwn(docs, id) && isDocModified(id, docs[id]));
    }

    // Drawer runtime state
    let hideTimer;
    let opener = null;
    let pinned = false;
    let current = null; // { id, blockId, diagramId, nodeId, nodeLabel, first, source, hasCode }
    let activeNodeEl = null;
    let suppressFocusOpen = false;

    // Live Preview editing state
    let liveBlocks = [];
    let activeBlockIdx = -1;
    let suppressBlurRender = false;
    let activeEditLineDelta = 0;

    // Close open menus helper
    function closeAllMenus() {
      downloadMenu.hidden = true;
      downloadToggle.setAttribute('aria-expanded', 'false');
      if (localMenu) {
        localMenu.hidden = true;
        localToggle?.setAttribute('aria-expanded', 'false');
      }
    }

    document.addEventListener('pointerdown', ev => {
      if (!ev.target.closest('.source-md-menu-wrap')) closeAllMenus();
    });

    // Window geometry: draggable, resizable, maximize/restore, always clamped inside viewport.
    function computeClampedGeometry(raw) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const shortOrNarrow = vw < 520 || vh < 460;
      const margin = shortOrNarrow ? 6 : 12;
      const maxW = Math.max(200, vw - margin * 2);
      const maxH = Math.max(120, vh - margin * 2);
      if (maximized) {
        return { left: margin, top: margin, width: maxW, height: maxH };
      }
      const defaultW = Math.min(620, maxW);
      const defaultH = Math.min(Math.round(vh * 0.84), maxH);
      const defaultL = Math.max(margin, vw - defaultW - margin);
      const defaultT = Math.max(margin, Math.round((vh - defaultH) / 2));
      if (shortOrNarrow && !raw) {
        return { left: margin, top: margin, width: maxW, height: maxH };
      }
      const minW = Math.min(340, maxW);
      const minH = Math.min(240, maxH);
      const w = Math.min(maxW, Math.max(minW, raw ? raw.width : defaultW));
      const h = Math.min(maxH, Math.max(minH, raw ? raw.height : defaultH));
      const l = Math.max(margin, Math.min(vw - w - margin, raw ? raw.left : defaultL));
      const t = Math.max(margin, Math.min(vh - h - margin, raw ? raw.top : defaultT));
      return { left: Math.round(l), top: Math.round(t), width: Math.round(w), height: Math.round(h) };
    }

    function applyWindowGeometry() {
      const g = computeClampedGeometry(userGeom);
      card.style.left = `${g.left}px`;
      card.style.top = `${g.top}px`;
      card.style.width = `${g.width}px`;
      card.style.height = `${g.height}px`;
      card.style.right = 'auto';
      card.style.bottom = 'auto';
      card.dataset.maximized = String(maximized);
      maximizeBtn.setAttribute('aria-pressed', String(maximized));
      const maxLabel = maximized ? messages.sourceRestoreWindow : messages.sourceMaximize;
      maximizeBtn.setAttribute('aria-label', maxLabel);
      maximizeBtn.title = maxLabel;
    }

    function toggleMaximize() {
      if (maximized) {
        maximized = false;
        if (preMaxGeom) userGeom = { ...preMaxGeom };
      } else {
        const box = card.getBoundingClientRect();
        preMaxGeom = userGeom || { left: box.left, top: box.top, width: box.width, height: box.height };
        maximized = true;
      }
      applyWindowGeometry();
    }

    // Drag to move via topbar
    let dragState = null;
    topbar.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      if (ev.target.closest('button, [role="tab"], a, input')) return;
      ev.preventDefault();
      if (maximized) {
        maximized = false;
        const restore = preMaxGeom || { width: Math.min(620, window.innerWidth - 32), height: Math.min(Math.round(window.innerHeight * 0.84), window.innerHeight - 32) };
        userGeom = {
          left: Math.round(ev.clientX - restore.width / 2),
          top: Math.max(8, Math.round(ev.clientY - 16)),
          width: restore.width,
          height: restore.height,
        };
        applyWindowGeometry();
      }
      const rect = card.getBoundingClientRect();
      dragState = {
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        origLeft: rect.left,
        origTop: rect.top,
        width: rect.width,
        height: rect.height,
      };
      card.dataset.dragging = 'true';
      topbar.setPointerCapture?.(ev.pointerId);
    });
    topbar.addEventListener('pointermove', ev => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 6;
      const left = Math.max(margin, Math.min(vw - dragState.width - margin, dragState.origLeft + dx));
      const top = Math.max(margin, Math.min(vh - dragState.height - margin, dragState.origTop + dy));
      userGeom = { left: Math.round(left), top: Math.round(top), width: Math.round(dragState.width), height: Math.round(dragState.height) };
      applyWindowGeometry();
    });
    const endDrag = ev => {
      if (!dragState || (ev.pointerId !== undefined && ev.pointerId !== dragState.pointerId)) return;
      topbar.releasePointerCapture?.(dragState.pointerId);
      dragState = null;
      delete card.dataset.dragging;
      persistPrefs();
    };
    topbar.addEventListener('pointerup', endDrag);
    topbar.addEventListener('pointercancel', endDrag);
    topbar.addEventListener('dblclick', ev => {
      if (ev.target.closest('button, [role="tab"], a, input')) return;
      toggleMaximize();
    });

    // Resize via 8 edge/corner handles
    let resizeState = null;
    all('[data-source-resize]', card).forEach(handle => {
      const dir = handle.dataset.sourceResize;
      handle.addEventListener('pointerdown', ev => {
        if (ev.button !== 0 || maximized) return;
        ev.preventDefault();
        ev.stopPropagation();
        const rect = card.getBoundingClientRect();
        resizeState = {
          dir,
          pointerId: ev.pointerId,
          startX: ev.clientX,
          startY: ev.clientY,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        };
        card.dataset.resizing = 'true';
        handle.setPointerCapture?.(ev.pointerId);
      });
      handle.addEventListener('pointermove', ev => {
        if (!resizeState || ev.pointerId !== resizeState.pointerId) return;
        const dx = ev.clientX - resizeState.startX;
        const dy = ev.clientY - resizeState.startY;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const margin = 6;
        const minW = Math.min(340, vw - margin * 2);
        const minH = Math.min(240, vh - margin * 2);
        let { left, top, width, height } = resizeState;
        if (dir.includes('e')) {
          width = Math.max(minW, Math.min(vw - left - margin, resizeState.width + dx));
        }
        if (dir.includes('s')) {
          height = Math.max(minH, Math.min(vh - top - margin, resizeState.height + dy));
        }
        if (dir.includes('w')) {
          const maxLeft = resizeState.left + resizeState.width - minW;
          const nextLeft = Math.max(margin, Math.min(maxLeft, resizeState.left + dx));
          width = resizeState.width + (resizeState.left - nextLeft);
          left = nextLeft;
        }
        if (dir.includes('n')) {
          const maxTop = resizeState.top + resizeState.height - minH;
          const nextTop = Math.max(margin, Math.min(maxTop, resizeState.top + dy));
          height = resizeState.height + (resizeState.top - nextTop);
          top = nextTop;
        }
        userGeom = { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) };
        applyWindowGeometry();
      });
      const endResize = ev => {
        if (!resizeState || (ev.pointerId !== undefined && ev.pointerId !== resizeState.pointerId)) return;
        handle.releasePointerCapture?.(resizeState.pointerId);
        resizeState = null;
        delete card.dataset.resizing;
        persistPrefs();
      };
      handle.addEventListener('pointerup', endResize);
      handle.addEventListener('pointercancel', endResize);
    });

    window.addEventListener('resize', () => {
      if (!card.hidden) applyWindowGeometry();
    });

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

    function updateStatusAndToolbar() {
      const editedIds = editedSourceIds();
      if (downloadEditedBtn) downloadEditedBtn.disabled = editedIds.length === 0;
      if (localWrap) localWrap.hidden = !hasFsAccess();

      if (!current?.hasCode) {
        toolbar.hidden = true;
        statusEl.hidden = true;
        return;
      }
      toolbar.hidden = false;
      statusEl.hidden = false;
      const md = getDocText(current.id);
      const codeDirty = isCodeDifferentFromOriginal(current.id, md);
      const docDirty = isDocModified(current.id, md);
      resetCodeBtn.disabled = !codeDirty;
      if (resetAllBtn) resetAllBtn.disabled = !docDirty;

      stageEl.dataset.mode = mode;
      stageEl.dataset.showLines = String(showLineNumbers);
      lineNumbersBtn.setAttribute('aria-pressed', String(showLineNumbers));
      for (const btn of modeButtons) {
        btn.setAttribute('aria-pressed', String(btn.dataset.mdMode === mode));
      }

      const bound = boundFiles.get(current.id);
      if (bound) {
        statusEl.textContent = formatMessage(
          bound.dirty ? messages.sourceBoundUnsaved : messages.sourceBoundSynced,
          bound.name,
        );
        statusEl.dataset.unsaved = String(Boolean(bound.dirty));
        if (localSaveBtn) localSaveBtn.hidden = false;
        if (localUnbindBtn) localUnbindBtn.hidden = false;
      } else {
        statusEl.textContent = messages.sourceStatusSaved;
        delete statusEl.dataset.unsaved;
        if (localSaveBtn) localSaveBtn.hidden = true;
        if (localUnbindBtn) localUnbindBtn.hidden = true;
      }
    }

    function updateBadgesAndTabs() {
      const editedIds = editedSourceIds();
      const count = editedIds.length;
      if (mastheadCountEl) mastheadCountEl.textContent = String(count);
      if (mastheadToggle) {
        mastheadToggle.hidden = count === 0;
        mastheadToggle.setAttribute('aria-expanded', String(!card.hidden));
      }
      for (const entry of allNodeEntries) {
        const has = Boolean(entry.sourceId && hasEditedDoc(entry.sourceId));
        entry.node.classList.toggle('has-source-notes', has);
        if (has) entry.node.dataset.sourceNoted = 'true';
        else delete entry.node.dataset.sourceNoted;
      }
      updateStatusAndToolbar();
      renderFileTabs();
    }

    function createEditedGlyphSvg() {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'source-md-tab-icon');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M3.5 2.5h6l3 3v8h-9zM9.5 2.5V5.5h3M5.5 8.5h5M5.5 11h3.5');
      svg.append(path);
      return svg;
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
        const edited = hasEditedDoc(entry.sourceId);
        const kids = [domEl('span', {}, fileShort)];
        // Use a subtle document icon (never a circular dot) to indicate saved notes/edits.
        if (edited) kids.push(createEditedGlyphSvg());
        const btn = domEl('button', {
          type: 'button',
          role: 'tab',
          class: 'source-md-tab',
          'aria-selected': String(active),
          'data-md-tab-node': entry.nodeId,
          title: `${entry.label}${src.path ? ` · ${src.path}` : ''}`,
        }, ...kids);
        btn.addEventListener('click', () => {
          commitActiveBlock(false);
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
      commitActiveBlock(false);
      closeAllMenus();
      clearTimeout(hideTimer);
      pinned = false;
      card.hidden = true;
      clearActiveNode();
      updateBadgesAndTabs();
      if (restoreFocus && opener) {
        suppressFocusOpen = true;
        try { opener.focus({ preventScroll: true }); } finally { suppressFocusOpen = false; }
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
      }, 120);
    };

    function setCurrentDoc(nextText, { markBoundDirty = true } = {}) {
      if (!current?.hasCode) return;
      const norm = normalizeNewlines(nextText);
      if (isDocModified(current.id, norm)) docs[current.id] = norm;
      else delete docs[current.id];
      if (markBoundDirty) {
        const bound = boundFiles.get(current.id);
        if (bound) bound.dirty = true;
      }
      persistDocs();
      updateBadgesAndTabs();
    }

    function toggleTaskCheckbox(lineIndex) {
      if (!current?.hasCode) return;
      const lines = getDocText(current.id).split('\n');
      if (lineIndex < 0 || lineIndex >= lines.length) return;
      lines[lineIndex] = lines[lineIndex].replace(/^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\]/, (_, pre, mark) => (
        `${pre}[${mark.toLowerCase() === 'x' ? ' ' : 'x'}]`
      ));
      const nextMd = lines.join('\n');
      setCurrentDoc(nextMd);
      if (mode === 'split') {
        sourceTa.value = nextMd;
        renderPreviewInto(previewEl, nextMd);
      } else if (mode === 'reading') {
        renderPreviewInto(previewEl, nextMd);
      } else if (mode === 'live') {
        renderLive();
      }
    }

    // Render a single parsed Markdown block into DOM elements.
    function renderBlockContent(block, blockIdx, firstCodeBlockIdx) {
      if (block.kind === 'heading') {
        const tag = `h${block.level}`;
        const h = domEl(tag, { class: `source-md-h source-md-h${block.level}` });
        h.innerHTML = renderInlineMarkdown(block.text, allowRelative);
        return h;
      }
      if (block.kind === 'hr') {
        return domEl('hr', { class: 'source-md-hr' });
      }
      if (block.kind === 'quote') {
        const bq = domEl('blockquote', { class: 'source-md-quote' });
        const innerBlocks = parseMarkdownBlocks(block.inner);
        for (const ib of innerBlocks) {
          if (ib.kind === 'blank') continue;
          bq.append(renderBlockContent(ib, -1, -1));
        }
        return bq;
      }
      if (block.kind === 'table') {
        const table = domEl('table', { class: 'source-md-table' });
        const thead = domEl('thead', {});
        const headRow = domEl('tr', {});
        block.headers.forEach((cell, cIdx) => {
          const th = domEl('th', { style: block.alignments[cIdx] ? `text-align:${block.alignments[cIdx]}` : '' });
          th.innerHTML = renderInlineMarkdown(cell, allowRelative);
          headRow.append(th);
        });
        thead.append(headRow);
        const tbody = domEl('tbody', {});
        for (const row of block.rows) {
          const tr = domEl('tr', {});
          block.headers.forEach((_, cIdx) => {
            const td = domEl('td', { style: block.alignments[cIdx] ? `text-align:${block.alignments[cIdx]}` : '' });
            td.innerHTML = renderInlineMarkdown(row[cIdx] || '', allowRelative);
            tr.append(td);
          });
          tbody.append(tr);
        }
        table.append(thead, tbody);
        return domEl('div', { class: 'source-md-table-wrap' }, table);
      }
      if (block.kind === 'list') {
        const isOrdered = block.items[0]?.ordered;
        const hasTasks = block.items.some(item => item.task !== null);
        const listEl = domEl(isOrdered ? 'ol' : 'ul', {
          class: `source-md-list${hasTasks ? ' source-md-list--tasks' : ''}`,
          ...(isOrdered && block.items[0]?.number && block.items[0].number !== 1 ? { start: String(block.items[0].number) } : {}),
        });
        const baseIndent = Math.min(...block.items.map(it => it.indent));
        for (const item of block.items) {
          const li = domEl('li', {});
          const extraLevels = Math.floor(Math.max(0, item.indent - baseIndent) / 2);
          if (extraLevels > 0) li.style.marginLeft = `${extraLevels * 18}px`;
          if (item.task !== null) {
            li.className = 'source-md-task';
            li.dataset.checked = String(item.task);
            const cb = domEl('input', {
              type: 'checkbox',
              'data-md-task-line': String(item.lineIndex),
            });
            cb.checked = item.task;
            cb.addEventListener('change', ev => {
              ev.stopPropagation();
              toggleTaskCheckbox(item.lineIndex);
            });
            const span = domEl('span', {});
            span.innerHTML = renderInlineMarkdown(item.text, allowRelative);
            li.append(cb, span);
          } else {
            li.innerHTML = renderInlineMarkdown(item.text, allowRelative);
          }
          listEl.append(li);
        }
        return listEl;
      }
      if (block.kind === 'code') {
        const isPrimary = blockIdx === firstCodeBlockIdx && current?.first > 1;
        const startNum = isPrimary ? current.first : 1;
        const lines = block.code.split('\n');
        const gutter = domEl('div', { class: 'source-md-gutter', 'aria-hidden': 'true' });
        const pre = domEl('pre', { class: 'source-md-pre' });
        const codeEl = domEl('code', {});
        const gFrag = document.createDocumentFragment();
        const cFrag = document.createDocumentFragment();
        for (let idx = 0; idx < lines.length; idx++) {
          gFrag.appendChild(domEl('span', { class: 'source-md-ln' }, String(startNum + idx)));
          const row = domEl('span', { class: 'source-md-crow' });
          row.innerHTML = highlightLine(lines[idx], block.lang);
          if (idx > 0) cFrag.appendChild(document.createTextNode('\n'));
          cFrag.appendChild(row);
        }
        gutter.appendChild(gFrag);
        codeEl.appendChild(cFrag);
        pre.appendChild(codeEl);

        const copyBtn = domEl('button', {
          type: 'button',
          class: 'source-md-codecopy',
          'data-md-copy-code': 'true',
        }, messages.sourceCopy);
        copyBtn.addEventListener('click', async ev => {
          ev.stopPropagation();
          try { await copyText(block.code, true); notify(messages.sourceCopied); }
          catch { notify(messages.snippetCopyFailed); }
        });
        const headItems = [];
        if (block.lang) headItems.push(domEl('span', { class: 'source-md-codelang' }, block.lang));
        headItems.push(copyBtn);
        const head = domEl('div', { class: 'source-md-codehead' }, ...headItems);
        const body = domEl('div', { class: 'source-md-codebody' }, gutter, pre);
        return domEl('div', { class: 'source-md-codewrap' }, head, body);
      }
      const p = domEl('p', { class: 'source-md-p' });
      p.innerHTML = renderInlineMarkdown(block.text ?? block.raw, allowRelative);
      return p;
    }

    function renderPreviewInto(container, md) {
      const blocks = parseMarkdownBlocks(md);
      const firstCodeIdx = blocks.findIndex(b => b.kind === 'code');
      const frag = document.createDocumentFragment();
      blocks.forEach((block, idx) => {
        if (block.kind === 'blank') return;
        const wrap = domEl('div', {
          class: 'source-md-block',
          'data-md-kind': block.kind,
        }, renderBlockContent(block, idx, firstCodeIdx));
        frag.appendChild(wrap);
      });
      container.replaceChildren(frag);
    }

    function prevEditableIdx(fromIdx) {
      for (let j = fromIdx - 1; j >= 0; j--) {
        if (liveBlocks[j].kind !== 'blank') return j;
      }
      return -1;
    }

    function nextEditableIdx(fromIdx) {
      for (let j = fromIdx + 1; j < liveBlocks.length; j++) {
        if (liveBlocks[j].kind !== 'blank') return j;
      }
      return -1;
    }

    function commitActiveBlock(rerender = true) {
      if (activeBlockIdx < 0) return;
      const ta = liveEl.querySelector('.source-md-active-ta');
      if (ta && liveBlocks[activeBlockIdx]) {
        liveBlocks[activeBlockIdx].raw = normalizeNewlines(ta.value);
        setCurrentDoc(liveBlocks.map(b => b.raw).join('\n'));
      }
      activeBlockIdx = -1;
      activeEditLineDelta = 0;
      if (rerender && mode === 'live' && current?.hasCode) renderLive();
    }

    function activateBlock(idx, caretMode = 'end') {
      if (!current?.hasCode || mode !== 'live') return;
      if (idx < 0 || idx >= liveBlocks.length) return;
      activeBlockIdx = idx;
      activeEditLineDelta = 0;
      renderLive({ focusActive: true, caretMode });
    }

    function activateTailNote() {
      if (!current?.hasCode || mode !== 'live') return;
      commitActiveBlock(false);
      const curMd = getDocText(current.id);
      const trimmed = curMd.trimEnd();
      const nextMd = trimmed ? `${trimmed}\n\n` : '';
      liveBlocks = parseMarkdownBlocks(nextMd);
      // Ensure a dedicated trailing editable paragraph block exists.
      if (liveBlocks.length && liveBlocks[liveBlocks.length - 1].kind === 'blank') {
        liveBlocks[liveBlocks.length - 1] = {
          kind: 'paragraph',
          text: '',
          startLine: liveBlocks[liveBlocks.length - 1].startLine,
          endLine: liveBlocks[liveBlocks.length - 1].startLine,
          raw: '',
        };
      } else {
        const lineNum = nextMd.split('\n').length;
        liveBlocks.push({ kind: 'blank', startLine: lineNum, endLine: lineNum, raw: '' });
        liveBlocks.push({ kind: 'paragraph', text: '', startLine: lineNum + 1, endLine: lineNum + 1, raw: '' });
      }
      activeBlockIdx = liveBlocks.length - 1;
      renderLive({ focusActive: true, caretMode: 'end', preserveBlocks: true });
    }

    function renderLive(opts = {}) {
      if (!current?.hasCode) return;
      const scrollTop = liveEl.scrollTop;
      if (!opts.preserveBlocks) {
        liveBlocks = parseMarkdownBlocks(getDocText(current.id));
      }
      const firstCodeIdx = liveBlocks.findIndex(b => b.kind === 'code');
      const frag = document.createDocumentFragment();
      let activeTa = null;

      liveBlocks.forEach((block, idx) => {
        if (block.kind === 'blank') return;
        const wrap = domEl('div', {
          class: 'source-md-block',
          'data-md-block-index': String(idx),
          'data-md-kind': block.kind,
          'data-md-start-line': String(block.startLine),
          ...(idx === activeBlockIdx ? { 'data-md-editing': 'true' } : {}),
        });

        if (idx === activeBlockIdx) {
          const origLineCount = block.raw.split('\n').length;
          const ta = domEl('textarea', {
            class: 'source-md-active-ta',
            'data-md-active-kind': block.kind,
            rows: '1',
            spellcheck: block.kind === 'code' ? 'false' : 'true',
            placeholder: block.kind === 'paragraph' ? messages.sourceMdPlaceholder : '',
          });
          ta.value = block.raw;
          ta.addEventListener('input', () => {
            liveBlocks[idx].raw = normalizeNewlines(ta.value);
            activeEditLineDelta = liveBlocks[idx].raw.split('\n').length - origLineCount;
            autoResizeTextarea(ta);
            setCurrentDoc(liveBlocks.map(b => b.raw).join('\n'));
          });
          ta.addEventListener('keydown', ev => {
            if (ev.key === 'Escape') {
              ev.preventDefault();
              ev.stopPropagation();
              commitActiveBlock(true);
              return;
            }
            if (handleMarkdownKeydown(ev, ta, {
              onSave: saveCurrentDocAction,
              onToggleMode: () => setMode(mode === 'live' ? 'source' : 'live'),
            })) return;

            // Seamless arrow navigation across adjacent blocks (Obsidian-style).
            if (ev.key === 'ArrowUp' && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
              if (!ta.value.slice(0, ta.selectionStart).includes('\n')) {
                const prev = prevEditableIdx(idx);
                if (prev >= 0) {
                  ev.preventDefault();
                  const prevStartLine = liveBlocks[prev].startLine;
                  commitActiveBlock(false);
                  liveBlocks = parseMarkdownBlocks(getDocText(current.id));
                  const target = liveBlocks.findIndex(b => b.kind !== 'blank' && b.startLine <= prevStartLine && b.endLine >= prevStartLine);
                  activateBlock(target >= 0 ? target : Math.max(0, prev), 'end');
                }
              }
            } else if (ev.key === 'ArrowDown' && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
              if (!ta.value.slice(ta.selectionEnd).includes('\n')) {
                const next = nextEditableIdx(idx);
                if (next >= 0) {
                  ev.preventDefault();
                  const nextTargetLine = liveBlocks[next].startLine + activeEditLineDelta;
                  commitActiveBlock(false);
                  liveBlocks = parseMarkdownBlocks(getDocText(current.id));
                  const target = liveBlocks.findIndex(b => b.kind !== 'blank' && b.startLine >= nextTargetLine);
                  if (target >= 0) activateBlock(target, 'start');
                  else activateTailNote();
                } else if (ta.value.trim()) {
                  ev.preventDefault();
                  activateTailNote();
                }
              }
            } else if (ev.key === 'Backspace' && ta.selectionStart === 0 && ta.selectionEnd === 0 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
              const prev = prevEditableIdx(idx);
              if (prev >= 0) {
                ev.preventDefault();
                const prevRaw = liveBlocks[prev].raw;
                const curRaw = ta.value;
                const joinOffset = prevRaw.length;
                const merged = prevRaw + curRaw;
                liveBlocks.splice(prev, idx - prev + 1, {
                  ...liveBlocks[prev],
                  raw: merged,
                });
                const full = liveBlocks.map(b => b.raw).join('\n');
                setCurrentDoc(full);
                liveBlocks = parseMarkdownBlocks(full);
                const mergedIdx = Math.min(prev, liveBlocks.length - 1);
                activeBlockIdx = mergedIdx;
                renderLive({ focusActive: true, caretOffset: joinOffset });
              }
            }
          });
          ta.addEventListener('blur', () => {
            if (suppressBlurRender) return;
            commitActiveBlock(true);
          });
          wrap.append(ta);
          activeTa = ta;
        } else {
          wrap.append(renderBlockContent(block, idx, firstCodeIdx));
        }
        frag.appendChild(wrap);
      });

      const nonBlankCount = liveBlocks.filter(b => b.kind !== 'blank').length;
      const showTailHint = activeBlockIdx < 0 && nonBlankCount <= 1;
      const tail = domEl('div', {
        class: 'source-md-live-tail',
        'data-md-live-tail': 'true',
      }, showTailHint ? messages.sourceMdPlaceholder : '');
      frag.appendChild(tail);

      liveEl.replaceChildren(frag);
      if (activeTa) {
        autoResizeTextarea(activeTa);
        if (opts.focusActive) {
          activeTa.focus({ preventScroll: true });
          const pos = typeof opts.caretOffset === 'number'
            ? Math.max(0, Math.min(activeTa.value.length, opts.caretOffset))
            : opts.caretMode === 'start' ? 0 : activeTa.value.length;
          activeTa.setSelectionRange(pos, pos);
          activeTa.scrollIntoView({ block: 'nearest' });
        }
      }
      if (!opts.focusActive) liveEl.scrollTop = scrollTop;
    }

    // Delegated Live Preview click / smooth block switching (preserves text drag selection & interactive controls).
    liveEl.addEventListener('mousedown', ev => {
      if (mode !== 'live' || activeBlockIdx < 0) return;
      if (ev.target.closest('.source-md-active-ta')) return;
      if (ev.target.closest('a, input[type="checkbox"], [data-md-copy-code]')) {
        suppressBlurRender = true;
        return;
      }
      if (ev.target.closest('.source-md-block, [data-md-live-tail]')) {
        suppressBlurRender = true;
      }
    });

    window.addEventListener('mouseup', () => {
      if (!suppressBlurRender) return;
      setTimeout(() => {
        if (suppressBlurRender) {
          suppressBlurRender = false;
          if (activeBlockIdx >= 0 && !liveEl.querySelector('.source-md-active-ta:focus')) {
            commitActiveBlock(true);
          }
        }
      }, 0);
    });

    liveEl.addEventListener('click', ev => {
      if (mode !== 'live' || !current?.hasCode) return;
      if (ev.target.closest('.source-md-active-ta')) return;
      if (ev.target.closest('a, input[type="checkbox"], [data-md-copy-code]')) {
        if (suppressBlurRender) {
          suppressBlurRender = false;
          commitActiveBlock(true);
        }
        return;
      }
      // Preserve user drag-to-copy selection in Live Preview instead of hijacking into edit mode.
      const selText = window.getSelection?.()?.toString() || '';
      if (selText.length > 0) {
        if (suppressBlurRender) {
          suppressBlurRender = false;
          commitActiveBlock(true);
        }
        return;
      }

      const wasSwitching = suppressBlurRender;
      suppressBlurRender = false;
      const tailHit = ev.target.closest('[data-md-live-tail]');
      if (tailHit) {
        activateTailNote();
        return;
      }
      const blockEl = ev.target.closest('.source-md-block[data-md-block-index]');
      if (!blockEl) return;
      const clickedIdx = Number(blockEl.dataset.mdBlockIndex);
      const clickedStartLine = Number(blockEl.dataset.mdStartLine);
      if (wasSwitching && activeBlockIdx >= 0) {
        const adjustedLine = clickedIdx > activeBlockIdx ? clickedStartLine + activeEditLineDelta : clickedStartLine;
        commitActiveBlock(false);
        liveBlocks = parseMarkdownBlocks(getDocText(current.id));
        const nextIdx = liveBlocks.findIndex(b => b.kind !== 'blank' && b.startLine <= adjustedLine && b.endLine >= adjustedLine);
        activateBlock(nextIdx >= 0 ? nextIdx : Math.min(clickedIdx, liveBlocks.length - 1), 'end');
      } else {
        activateBlock(clickedIdx, 'end');
      }
    });

    function renderEditor() {
      if (!current?.hasCode) {
        stageEl.hidden = true;
        updateStatusAndToolbar();
        return;
      }
      stageEl.hidden = false;
      stageEl.dataset.mode = mode;
      stageEl.dataset.showLines = String(showLineNumbers);
      const md = getDocText(current.id);

      liveEl.hidden = mode !== 'live';
      sourceTa.hidden = mode !== 'source' && mode !== 'split';
      previewEl.hidden = mode !== 'split' && mode !== 'reading';

      if (mode === 'live') {
        previewEl.replaceChildren();
        renderLive();
      } else if (mode === 'source') {
        liveEl.replaceChildren();
        previewEl.replaceChildren();
        sourceTa.value = md;
      } else if (mode === 'split') {
        liveEl.replaceChildren();
        sourceTa.value = md;
        renderPreviewInto(previewEl, md);
      } else if (mode === 'reading') {
        liveEl.replaceChildren();
        renderPreviewInto(previewEl, md);
      }
      updateStatusAndToolbar();
    }

    function setMode(nextMode) {
      if (!['live', 'source', 'split', 'reading'].includes(nextMode)) return;
      commitActiveBlock(false);
      mode = nextMode;
      persistPrefs();
      renderEditor();
      if (mode === 'source' || mode === 'split') sourceTa.focus({ preventScroll: true });
    }

    // Full-doc Source / Split textarea events
    sourceTa.addEventListener('input', () => {
      if (!current?.hasCode) return;
      setCurrentDoc(sourceTa.value);
      if (mode === 'split') renderPreviewInto(previewEl, sourceTa.value);
    });
    sourceTa.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        sourceTa.blur();
        return;
      }
      handleMarkdownKeydown(ev, sourceTa, {
        onSave: saveCurrentDocAction,
        onToggleMode: () => setMode(mode === 'source' ? 'live' : 'source'),
      });
    });

    // Save action (Ctrl+S): always persisted to localStorage, and writes directly to bound local .md file if bound.
    async function writeBoundFile(id) {
      const bound = boundFiles.get(id);
      if (!bound?.handle) return false;
      try {
        const writable = await bound.handle.createWritable();
        await writable.write(getDocText(id));
        await writable.close();
        bound.dirty = false;
        updateStatusAndToolbar();
        notify(formatMessage(messages.sourceFileWriteDone, bound.name));
        return true;
      } catch {
        notify(messages.sourceFileWriteFailed);
        return false;
      }
    }

    async function saveCurrentDocAction() {
      if (!current?.hasCode) return;
      if (mode === 'live' && activeBlockIdx >= 0) {
        const ta = liveEl.querySelector('.source-md-active-ta');
        if (ta && liveBlocks[activeBlockIdx]) {
          liveBlocks[activeBlockIdx].raw = normalizeNewlines(ta.value);
          setCurrentDoc(liveBlocks.map(b => b.raw).join('\n'));
        }
      } else if (mode === 'source' || mode === 'split') {
        setCurrentDoc(sourceTa.value);
      } else {
        persistDocs();
      }
      if (boundFiles.has(current.id)) {
        await writeBoundFile(current.id);
      } else {
        notify(messages.sourceSaved);
      }
    }

    // Reset Original Code (restores Agent's original source code block while keeping surrounding user notes intact).
    function resetOriginalCode(id = current?.id) {
      if (!id) return;
      const src = sourceLookup(id);
      if (!src.path || typeof src.text !== 'string') return;
      if (current?.id === id) commitActiveBlock(false);

      const curMd = getDocText(id);
      const blocks = parseMarkdownBlocks(curMd);
      const firstCodeIdx = blocks.findIndex(b => b.kind === 'code');
      const hasOtherContent = blocks.some((b, idx) => b.kind !== 'blank' && idx !== firstCodeIdx);

      const lang = fenceLangFor(src.path);
      const origCode = normalizeNewlines(src.text);
      const fence = fenceDelimiterFor(origCode);
      const canonicalFence = `${fence}${lang}\n${origCode}\n${fence}`;

      let nextMd;
      if (!hasOtherContent) {
        nextMd = defaultMarkdownFor(src);
      } else if (firstCodeIdx >= 0) {
        blocks[firstCodeIdx] = { ...blocks[firstCodeIdx], raw: canonicalFence };
        nextMd = blocks.map(b => b.raw).join('\n');
      } else {
        nextMd = `${canonicalFence}\n\n${curMd.trimStart()}`;
      }

      if (isDocModified(id, nextMd)) docs[id] = nextMd;
      else delete docs[id];
      const bound = boundFiles.get(id);
      if (bound) bound.dirty = true;
      persistDocs();
      if (current?.id === id && !card.hidden) renderEditor();
      updateBadgesAndTabs();
      notify(messages.sourceResetCodeDone);
    }

    function resetAllDoc(id = current?.id) {
      if (!id) return;
      if (current?.id === id) commitActiveBlock(false);
      delete docs[id];
      const bound = boundFiles.get(id);
      if (bound) bound.dirty = true;
      persistDocs();
      if (current?.id === id && !card.hidden) renderEditor();
      updateBadgesAndTabs();
      notify(messages.sourceResetAllDone);
    }

    // Export Markdown builders
    function exportSingleMarkdown(id) {
      return getDocText(id);
    }

    function exportCollectionMarkdown(ids) {
      return ids.map(id => {
        const src = sourceLookup(id);
        const nodeEntry = nodeBySource.get(id);
        const title = nodeEntry?.label || src.title || src.path || id;
        const loc = src.path ? `${src.path}${src.lines ? `:${src.lines.join('–')}` : ''}${src.revision ? ` @ ${String(src.revision).slice(0, 7)}` : ''}` : id;
        return `## ${title} (\`${loc}\`)\n\n${getDocText(id).trim()}`;
      }).join('\n\n---\n\n');
    }

    // Toolbar actions
    for (const btn of modeButtons) {
      btn.addEventListener('click', () => setMode(btn.dataset.mdMode));
    }

    lineNumbersBtn.addEventListener('click', () => {
      showLineNumbers = !showLineNumbers;
      stageEl.dataset.showLines = String(showLineNumbers);
      lineNumbersBtn.setAttribute('aria-pressed', String(showLineNumbers));
      persistPrefs();
    });

    insertCodeBtn.addEventListener('click', () => {
      if (!current?.hasCode) return;
      const snippet = '```\n\n```';
      if (mode === 'source' || mode === 'split') {
        const s = sourceTa.selectionStart;
        const e = sourceTa.selectionEnd;
        const sel = sourceTa.value.slice(s, e);
        const insert = sel ? `\`\`\`\n${sel}\n\`\`\`` : snippet;
        sourceTa.setRangeText(insert, s, e, 'end');
        sourceTa.setSelectionRange(s + 4, s + 4 + sel.length);
        sourceTa.dispatchEvent(new Event('input', { bubbles: true }));
        sourceTa.focus();
      } else {
        commitActiveBlock(false);
        const cur = getDocText(current.id).trimEnd();
        const next = cur ? `${cur}\n\n${snippet}\n` : `${snippet}\n`;
        setCurrentDoc(next);
        if (mode === 'reading') mode = 'live';
        liveBlocks = parseMarkdownBlocks(next);
        const newIdx = liveBlocks.length - 1 - (liveBlocks[liveBlocks.length - 1]?.kind === 'blank' ? 1 : 0);
        activateBlock(Math.max(0, newIdx), 'start');
        const activeTa = liveEl.querySelector('.source-md-active-ta');
        if (activeTa) activeTa.setSelectionRange(4, 4);
      }
    });

    resetCodeBtn.addEventListener('click', () => resetOriginalCode(current?.id));
    resetAllBtn.addEventListener('click', () => { closeAllMenus(); resetAllDoc(current?.id); });

    // Import .md via file input + drag-and-drop
    function loadImportedText(text, filename) {
      if (!current?.hasCode) return;
      commitActiveBlock(false);
      setCurrentDoc(text);
      renderEditor();
      notify(formatMessage(messages.sourceImported, filename || 'note.md'));
    }

    importBtn.addEventListener('click', () => {
      if (!current?.hasCode) return;
      fileInput.value = '';
      fileInput.click();
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        loadImportedText(text, file.name);
      } catch {}
    });

    let dragDepth = 0;
    stageEl.addEventListener('dragenter', ev => {
      if (!current?.hasCode || !ev.dataTransfer?.types?.includes('Files')) return;
      ev.preventDefault();
      dragDepth++;
      dropOverlay.hidden = false;
    });
    stageEl.addEventListener('dragover', ev => {
      if (!current?.hasCode || !ev.dataTransfer?.types?.includes('Files')) return;
      ev.preventDefault();
    });
    stageEl.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.hidden = true;
    });
    stageEl.addEventListener('drop', async ev => {
      dragDepth = 0;
      dropOverlay.hidden = true;
      const file = ev.dataTransfer?.files?.[0];
      if (!file || !current?.hasCode) return;
      ev.preventDefault();
      try {
        const text = await file.text();
        loadImportedText(text, file.name);
      } catch {}
    });

    // Local File System Access API menu (Chrome/Edge)
    localToggle?.addEventListener('click', ev => {
      ev.stopPropagation();
      const willOpen = localMenu.hidden;
      closeAllMenus();
      if (willOpen) {
        localMenu.hidden = false;
        localToggle.setAttribute('aria-expanded', 'true');
      }
    });

    localOpenBtn?.addEventListener('click', async () => {
      closeAllMenus();
      if (!current?.hasCode || typeof window.showOpenFilePicker !== 'function') return;
      try {
        const [handle] = await window.showOpenFilePicker({
          multiple: false,
          types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }],
        });
        if (!handle) return;
        const file = await handle.getFile();
        const text = await file.text();
        commitActiveBlock(false);
        boundFiles.set(current.id, { handle, name: handle.name || file.name, dirty: false });
        setCurrentDoc(text, { markBoundDirty: false });
        renderEditor();
        notify(formatMessage(messages.sourceImported, handle.name || file.name));
      } catch {}
    });

    localBindBtn?.addEventListener('click', async () => {
      closeAllMenus();
      if (!current?.hasCode || typeof window.showSaveFilePicker !== 'function') return;
      commitActiveBlock(false);
      const suggestedName = safeFilename(current.nodeLabel || current.source?.path?.split('/').at(-1) || current.id);
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName,
          types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }],
        });
        if (!handle) return;
        boundFiles.set(current.id, { handle, name: handle.name || suggestedName, dirty: true });
        await writeBoundFile(current.id);
      } catch {}
    });

    localSaveBtn?.addEventListener('click', async () => {
      closeAllMenus();
      if (!current?.hasCode) return;
      await saveCurrentDocAction();
    });

    localUnbindBtn?.addEventListener('click', () => {
      closeAllMenus();
      if (!current?.id) return;
      boundFiles.delete(current.id);
      updateStatusAndToolbar();
    });

    // Download .md options menu
    downloadToggle.addEventListener('click', ev => {
      ev.stopPropagation();
      const willOpen = downloadMenu.hidden;
      closeAllMenus();
      if (willOpen) {
        updateStatusAndToolbar();
        downloadMenu.hidden = false;
        downloadToggle.setAttribute('aria-expanded', 'true');
      }
    });

    downloadCurrentBtn.addEventListener('click', () => {
      closeAllMenus();
      if (!current?.hasCode) return;
      commitActiveBlock(false);
      const name = safeFilename(current.nodeLabel || current.source?.path?.split('/').at(-1) || current.id);
      triggerBlobDownload(name, exportSingleMarkdown(current.id));
    });

    downloadEditedBtn.addEventListener('click', () => {
      closeAllMenus();
      commitActiveBlock(false);
      const ids = editedSourceIds();
      if (!ids.length) { notify(messages.sourceNoEdits); return; }
      triggerBlobDownload(safeFilename(`${artifactId}-notes`, 'notes'), exportCollectionMarkdown(ids));
    });

    downloadAllBtn.addEventListener('click', () => {
      closeAllMenus();
      commitActiveBlock(false);
      const ids = allCodeSourceIds();
      if (!ids.length) return;
      triggerBlobDownload(safeFilename(`${artifactId}-all-sources`, 'sources'), exportCollectionMarkdown(ids));
    });

    copyMdBtn.addEventListener('click', async () => {
      closeAllMenus();
      if (!current?.hasCode) return;
      commitActiveBlock(false);
      try {
        await copyText(exportSingleMarkdown(current.id), true);
        notify(messages.sourceCopied);
      } catch {
        notify(messages.snippetCopyFailed);
      }
    });

    maximizeBtn.addEventListener('click', toggleMaximize);
    closeBtn.addEventListener('click', () => closeDrawer(true));

    // Prev / Next node navigation
    function updateNodeNav() {
      const list = current?.diagramId ? diagramEntries.get(current.diagramId) : null;
      if (!list || list.length < 2) {
        nodeNavEl.hidden = true;
        return;
      }
      const idx = list.findIndex(e => e.nodeId === current.nodeId);
      if (idx < 0) {
        nodeNavEl.hidden = true;
        return;
      }
      nodeNavEl.hidden = false;
      navPosEl.textContent = `${idx + 1} / ${list.length}`;
      prevNodeBtn.disabled = idx === 0;
      nextNodeBtn.disabled = idx === list.length - 1;
    }

    function stepNode(delta) {
      const list = current?.diagramId ? diagramEntries.get(current.diagramId) : null;
      if (!list || !list.length) return;
      const idx = list.findIndex(e => e.nodeId === current.nodeId);
      const next = list[idx + delta];
      if (!next) return;
      commitActiveBlock(false);
      show(next.node, next.sourceId, next.blockId, {
        pin: true,
        diagramId: next.diagramId,
        nodeId: next.nodeId,
        nodeLabel: next.label,
      });
    }
    prevNodeBtn.addEventListener('click', () => stepNode(-1));
    nextNodeBtn.addEventListener('click', () => stepNode(1));

    if (mastheadToggle) {
      mastheadToggle.addEventListener('click', () => {
        if (!card.hidden && pinned) {
          closeDrawer(false);
          return;
        }
        const firstEditedId = editedSourceIds()[0];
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
      commitActiveBlock(false);
      closeAllMenus();
      opener = link;
      if (options.pin) pinned = true;

      const host = (() => { try { return new URL(source.url).host.replace(/^www\./, ''); } catch { return ''; } })();
      const where = source.path ? `${source.path}${source.lines ? `:${source.lines.join('–')}` : ''}` : host || (content ? source.title || '' : '');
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
      current = { id, blockId, diagramId, nodeId, nodeLabel, first, source, hasCode };

      showText(noteEl, !source.path && source.text);
      if (!source.path && source.method) {
        noteEl.hidden = false;
        noteEl.append(domEl('span', {}, source.method));
      }

      const rawUrl = typeof source.url === 'string' ? source.url : '';
      const isWebUrl = /^https?:/i.test(rawUrl);
      const safeUrl = isSafeHref(rawUrl, allowRelative) ? rawUrl : '';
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
      footerLinks.replaceChildren(...footerItems);
      footer.hidden = !hasCode && !footerItems.length;

      setActiveNode(nodeId && link.matches?.('[data-node-id]') ? link : null);
      updateNodeNav();
      card.hidden = false;
      applyWindowGeometry();
      renderEditor();
      card.scrollTop = 0;
      liveEl.scrollTop = 0;
      previewEl.scrollTop = 0;
      sourceTa.scrollTop = 0;
      updateBadgesAndTabs();
    };

    // Click-only opening for mouse users (NO mouseenter/hover popup!).
    // Keyboard focus on citation links and paragraph-only nodes remains accessible.
    all('.cite a[href^="#source-"]').forEach(link => {
      link.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        show(link, undefined, '', { pin: true });
      });
      link.addEventListener('focus', () => {
        if (!suppressFocusOpen && (!pinned || card.hidden)) show(link);
      });
      link.addEventListener('blur', scheduleHide);
    });

    for (const entry of allNodeEntries) {
      const { node, nodeId, label, sourceId, blockId, diagramId } = entry;
      node.classList.add('has-source');
      if (sourceId) {
        node.dataset.hasSourceCode = 'true';
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'button');
        node.setAttribute('aria-label', label);
        // Click or Enter/Space opens the floating Markdown editor (never opens on mouse hover!).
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
      }
      if (blockId) {
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'button');
        node.setAttribute('aria-label', label);
        node.setAttribute('aria-describedby', blockId);
        if (!sourceId) {
          node.addEventListener('focus', () => {
            if (!suppressFocusOpen && (!pinned || card.hidden)) {
              show(node, '', blockId, { diagramId, nodeId, nodeLabel: label });
            }
          });
          node.addEventListener('blur', scheduleHide);
          node.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            }
          });
        }
      }
    }

    document.addEventListener('keydown', event => {
      if (card.hidden) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && card.contains(document.activeElement)) {
        event.preventDefault();
        saveCurrentDocAction();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e' && card.contains(document.activeElement)) {
        event.preventDefault();
        setMode(mode === 'live' ? 'source' : 'live');
        return;
      }
      if (event.key === 'Escape') {
        if (!downloadMenu.hidden || (localMenu && !localMenu.hidden)) {
          event.preventDefault();
          closeAllMenus();
          return;
        }
        if (mode === 'live' && activeBlockIdx >= 0) {
          event.preventDefault();
          commitActiveBlock(true);
          return;
        }
        const restore = card.contains(document.activeElement) || event.target === opener;
        closeDrawer(restore);
      } else if (event.key === 'Tab' && !pinned && opener) {
        const links = all('a[href]', footerLinks);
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
      if (event.key !== docsStorageKey && event.key !== null) return;
      const stored = readStorageDocs();
      if (stored !== null) {
        docs = stored;
        if (!card.hidden) renderEditor();
        updateBadgesAndTabs();
      }
    });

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
      getMode: () => mode,
      setMode: next => setMode(next),
      getMarkdown: sourceId => getDocText(sourceId || current?.id),
      setMarkdown(sourceId, text) {
        const id = sourceId || current?.id;
        if (!id || typeof text !== 'string') return;
        const norm = normalizeNewlines(text);
        if (isDocModified(id, norm)) docs[id] = norm;
        else delete docs[id];
        persistDocs();
        if (current?.id === id && !card.hidden) renderEditor();
        updateBadgesAndTabs();
      },
      getEditedDocs: () => Object.fromEntries(editedSourceIds().map(id => [id, docs[id]])),
      resetOriginalCode: sourceId => resetOriginalCode(sourceId || current?.id),
      resetAll: sourceId => resetAllDoc(sourceId || current?.id),
      exportMarkdown(scope = 'current') {
        if (scope === 'current') return current?.id ? exportSingleMarkdown(current.id) : '';
        if (scope === 'edited') return exportCollectionMarkdown(editedSourceIds());
        if (scope === 'all') return exportCollectionMarkdown(allCodeSourceIds());
        return exportSingleMarkdown(scope);
      },
    };
  }

  setupSourceDrawer();
});
