(() => {
  'use strict';

  const STORAGE_KEYS = {
    BOOKMARKS: 'ot_exam_bookmarks',
    THEME: 'ot_exam_theme',
  };

  const YEARS = ['111', '112', '113', '114', '115'];
  const SUBJECTS = [
    { full: '生理障礙職能治療學', short: '生理' },
    { full: '心理障礙職能治療學', short: '心理' },
    { full: '小兒職能治療學', short: '小兒' },
  ];
  const IMAGE_KEYWORDS = ['如圖', '附圖', '下圖', '圖示'];
  const IMAGE_QUESTION_IDS = new Set([
    '111_心理_07',
    '111_心理_08',
    '111_生理_41',
    '112_心理_10',
    '113_心理_02',
    '113_心理_03',
    '113_心理_04',
    '114_心理_13',
    '114_生理_77',
    '115_生理_13',
  ]);
  const VALID_THEMES = new Set([
    'clinical-blue',
    'warm-paper',
    'dark-focus',
    'sage-green',
    'lavender-mist',
  ]);
  const OPTION_KEYS = ['A', 'B', 'C', 'D'];

  const state = {
    questions: [],
    filteredQuestions: [],
    mode: 'reading', // 'reading' | 'practice'
    searchQuery: '',
    searchTerms: [],
    selectedYears: new Set(YEARS),
    selectedSubjects: new Set(SUBJECTS.map((s) => s.full)),
    onlyBookmarked: false,
    onlyWithImage: false,
    bookmarks: new Set(),
    practiceResponses: new Map(), // id -> { selected: string, isCorrect: boolean }
    peekedIds: new Set(),
    currentPage: 1,
    pageSize: 20,
    theme: 'clinical-blue',
    forceDesktop: false,
  };

  // DOM References
  const dom = {
    viewportMeta: document.getElementById('viewport-meta'),
    btnModeReading: document.getElementById('btn-mode-reading'),
    btnModePractice: document.getElementById('btn-mode-practice'),
    themeSwatches: document.querySelectorAll('.theme-swatch'),
    themeSelect: document.getElementById('theme-select'),
    btnViewToggle: document.getElementById('btn-view-toggle'),
    searchInput: document.getElementById('search-input'),
    btnClearSearch: document.getElementById('btn-clear-search'),
    practiceScoreboard: document.getElementById('practice-scoreboard'),
    statAnswered: document.getElementById('stat-answered'),
    statCorrect: document.getElementById('stat-correct'),
    statAccuracy: document.getElementById('stat-accuracy'),
    scoreboardProgressFill: document.getElementById('scoreboard-progress-fill'),
    btnResetPractice: document.getElementById('btn-reset-practice'),
    btnToggleFilters: document.getElementById('btn-toggle-filters'),
    mobileFilterArrow: document.getElementById('mobile-filter-arrow'),
    filterSidebar: document.getElementById('filter-sidebar'),
    yearFilters: document.getElementById('year-filters'),
    subjectFilters: document.getElementById('subject-filters'),
    btnYearAll: document.getElementById('btn-year-all'),
    btnYearNone: document.getElementById('btn-year-none'),
    btnSubjectAll: document.getElementById('btn-subject-all'),
    btnSubjectNone: document.getElementById('btn-subject-none'),
    filterBookmarked: document.getElementById('filter-bookmarked'),
    filterWithImage: document.getElementById('filter-with-image'),
    countBookmarked: document.getElementById('count-bookmarked'),
    countWithImage: document.getElementById('count-with-image'),
    btnResetFilters: document.getElementById('btn-reset-filters'),
    errorBanner: document.getElementById('error-banner'),
    resultsSummary: document.getElementById('results-summary'),
    pageSizeSelect: document.getElementById('page-size-select'),
    questionList: document.getElementById('question-list'),
    pagination: document.getElementById('pagination'),
    lightboxModal: document.getElementById('lightbox-modal'),
    lightboxBackdrop: document.getElementById('lightbox-backdrop'),
    lightboxClose: document.getElementById('lightbox-close'),
    lightboxImg: document.getElementById('lightbox-img'),
    lightboxCaption: document.getElementById('lightbox-caption'),
  };

  /* =========================================================
     Utilities: Storage, Escaping, Highlighting, Parsing
     ========================================================= */

  function loadStorageArray(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveBookmarks() {
    try {
      localStorage.setItem(
        STORAGE_KEYS.BOOKMARKS,
        JSON.stringify(Array.from(state.bookmarks))
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  function loadTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME);
      return VALID_THEMES.has(saved) ? saved : 'clinical-blue';
    } catch {
      return 'clinical-blue';
    }
  }

  function applyTheme(theme) {
    const nextTheme = VALID_THEMES.has(theme) ? theme : 'clinical-blue';
    state.theme = nextTheme;
    document.documentElement.setAttribute('data-theme', nextTheme);
    dom.themeSelect.value = nextTheme;
    dom.themeSwatches.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeValue === nextTheme);
    });
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, nextTheme);
    } catch {
      // Ignore storage errors
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Build search matchers from whitespace-separated query tokens.
   * Pure alphanumeric tokens (e.g., sci, cp, cva) use word-boundary matching;
   * CJK or mixed tokens use substring matching.
   */
  function buildSearchMatchers(rawQuery) {
    const tokens = String(rawQuery || '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return tokens.map((term) => {
      if (/^[a-z0-9]+$/i.test(term)) {
        const pattern = `\\b${escapeRegExp(term)}\\b`;
        return {
          term,
          isWordBoundary: true,
          testRegex: new RegExp(pattern, 'i'),
          globalRegex: new RegExp(pattern, 'gi'),
        };
      }
      return {
        term,
        isWordBoundary: false,
      };
    });
  }

  /**
   * Escape HTML first per segment and wrap case-insensitive term matches in <mark>.
   * Matches on raw text before escaping so HTML entities are never split or corrupted.
   */
  function highlightText(rawText, matchers) {
    const text = String(rawText ?? '');
    if (!matchers || matchers.length === 0) {
      return escapeHtml(text);
    }

    const lowerText = text.toLowerCase();
    const ranges = [];

    for (const matcher of matchers) {
      if (!matcher || !matcher.term) continue;
      if (matcher.isWordBoundary) {
        matcher.globalRegex.lastIndex = 0;
        let match;
        while ((match = matcher.globalRegex.exec(text)) !== null) {
          ranges.push([match.index, match.index + match[0].length]);
        }
      } else {
        let startIdx = 0;
        while (startIdx < lowerText.length) {
          const foundIdx = lowerText.indexOf(matcher.term, startIdx);
          if (foundIdx === -1) break;
          ranges.push([foundIdx, foundIdx + matcher.term.length]);
          startIdx = foundIdx + matcher.term.length;
        }
      }
    }

    if (ranges.length === 0) {
      return escapeHtml(text);
    }

    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [ranges[0].slice()];
    for (let i = 1; i < ranges.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = ranges[i];
      if (curr[0] <= prev[1]) {
        prev[1] = Math.max(prev[1], curr[1]);
      } else {
        merged.push(curr.slice());
      }
    }

    let result = '';
    let cursor = 0;
    for (const [start, end] of merged) {
      if (cursor < start) {
        result += escapeHtml(text.slice(cursor, start));
      }
      result += `<mark>${escapeHtml(text.slice(start, end))}</mark>`;
      cursor = end;
    }
    if (cursor < text.length) {
      result += escapeHtml(text.slice(cursor));
    }
    return result;
  }

  function parseAnswer(rawAnswer) {
    const raw = String(rawAnswer ?? '').trim();
    const matches = raw.toUpperCase().match(/[ABCD]/g) || [];
    const matchedSet = new Set(matches);
    const orderedKeys = OPTION_KEYS.filter((k) => matchedSet.has(k));

    if (orderedKeys.length > 0) {
      return {
        isBonus: false,
        correctKeys: orderedKeys,
        correctSet: matchedSet,
        display: orderedKeys.join('、'),
      };
    }

    if (!raw || raw.includes('一律給分') || raw.includes('送分') || raw.includes('均給分')) {
      return {
        isBonus: true,
        correctKeys: [],
        correctSet: new Set(),
        display: raw.includes('送分') ? '送分' : '一律給分',
      };
    }

    return {
      isBonus: false,
      correctKeys: [],
      correctSet: new Set(),
      display: raw,
    };
  }

  function resolveSubjectFull(questionObj) {
    const subj = String(questionObj.subject || '');
    const id = String(questionObj.id || '');
    for (const item of SUBJECTS) {
      if (subj === item.full || subj.includes(item.short) || id.includes(item.short)) {
        return item.full;
      }
    }
    return subj || '未分類科目';
  }

  function resolveYear(questionObj) {
    if (questionObj.year !== undefined && questionObj.year !== null && questionObj.year !== '') {
      return String(questionObj.year).trim();
    }
    const idMatch = String(questionObj.id || '').match(/^(\d{3})_/);
    return idMatch ? idMatch[1] : '';
  }

  function hasImageKeyword(questionText) {
    const text = String(questionText || '');
    return IMAGE_KEYWORDS.some((kw) => text.includes(kw));
  }

  function debounce(fn, delayMs) {
    let timerId = null;
    return (...args) => {
      clearTimeout(timerId);
      timerId = setTimeout(() => fn(...args), delayMs);
    };
  }

  /* =========================================================
     Data Loading & In-Memory Merging
     ========================================================= */

  async function fetchJsonStrict(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`無法載入 ${url}（HTTP ${response.status} ${response.statusText}）`);
    }
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch (err) {
      throw new Error(`${url} JSON 格式解析失敗：${err.message}`);
    }
  }

  function showErrorBanner(message) {
    dom.errorBanner.classList.remove('hidden');
    dom.errorBanner.innerHTML = `
      <strong>題庫資料載入失敗</strong>
      <p style="margin: 0.35rem 0 0;">若您是直接以 <code>file://</code> 開啟本網頁，瀏覽器安全原則可能會阻擋 <code>fetch()</code> 讀取本機 JSON。請改用本機伺服器（例如 Live Server 或 <code>python -m http.server</code>）或部署於 GitHub Pages 後開啟。</p>
      <pre>${escapeHtml(message)}</pre>
    `;
    dom.resultsSummary.textContent = '無法載入題庫資料';
  }

  function loadOfflineBundle() {
    if (window.__OT_OFFLINE_DATA__) {
      return Promise.resolve(window.__OT_OFFLINE_DATA__);
    }
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'data/offline-data.js?v=20261219-2';
      script.onload = () => {
        if (window.__OT_OFFLINE_DATA__) {
          resolve(window.__OT_OFFLINE_DATA__);
        } else {
          reject(new Error('data/offline-data.js 載入成功但未包含題庫資料。'));
        }
      };
      script.onerror = () => {
        reject(new Error('無法載入離線題庫資料 data/offline-data.js。'));
      };
      document.head.appendChild(script);
    });
  }

  async function loadAndMergeData() {
    let questionsRaw;
    let kwRaw;

    if (window.location.protocol === 'file:') {
      const bundle = await loadOfflineBundle();
      questionsRaw = bundle.questions;
      kwRaw = bundle.kw;
    } else {
      [questionsRaw, kwRaw] = await Promise.all([
        fetchJsonStrict('data/questions.json'),
        fetchJsonStrict('data/kw.ot.json').catch((err) => {
          if (err.message.includes('JSON 格式解析失敗')) {
            throw err;
          }
          // Allow graceful fallback if kw.ot.json is missing/unavailable
          return [];
        }),
      ]);
    }

    if (!Array.isArray(questionsRaw)) {
      throw new Error('data/questions.json 格式錯誤：最外層必須為陣列。');
    }

    const kwMap = new Map();
    if (Array.isArray(kwRaw)) {
      for (const entry of kwRaw) {
        if (!entry || !entry.id) continue;
        kwMap.set(String(entry.id), {
          concepts: Array.isArray(entry.concepts) ? entry.concepts.map(String) : [],
          keywords: Array.isArray(entry.keywords) ? entry.keywords.map(String) : [],
        });
      }
    }

    state.questions = questionsRaw.map((q) => {
      const id = String(q.id || '');
      const kwEntry = kwMap.get(id);
      const concepts = kwEntry ? kwEntry.concepts : [];
      const keywords = kwEntry ? kwEntry.keywords : [];
      const options = q.options && typeof q.options === 'object' ? q.options : {};
      const normalizedOptions = {
        A: String(options.A ?? ''),
        B: String(options.B ?? ''),
        C: String(options.C ?? ''),
        D: String(options.D ?? ''),
      };
      const year = resolveYear(q);
      const subjectFull = resolveSubjectFull(q);
      const questionText = String(q.question ?? '');
      const parsedAnswer = parseAnswer(q.answer);

      const searchableChunks = [
        id,
        questionText,
        normalizedOptions.A,
        normalizedOptions.B,
        normalizedOptions.C,
        normalizedOptions.D,
        ...concepts,
        ...keywords,
      ].map((s) => s.toLowerCase());

      return {
        id,
        year,
        subject: String(q.subject || subjectFull),
        subjectFull,
        question_number: q.question_number ?? '',
        question: questionText,
        options: normalizedOptions,
        parsedAnswer,
        concepts,
        keywords,
        hasImageHint: IMAGE_QUESTION_IDS.has(id) || hasImageKeyword(questionText),
        searchableChunks,
      };
    });
  }

  /* =========================================================
     Filter Sidebar Initialization & Filtering Engine
     ========================================================= */

  function buildFilterControls() {
    // Year counts
    const yearCounts = new Map(YEARS.map((y) => [y, 0]));
    const subjectCounts = new Map(SUBJECTS.map((s) => [s.full, 0]));
    let imageCount = 0;

    for (const q of state.questions) {
      if (yearCounts.has(q.year)) {
        yearCounts.set(q.year, yearCounts.get(q.year) + 1);
      }
      if (subjectCounts.has(q.subjectFull)) {
        subjectCounts.set(q.subjectFull, subjectCounts.get(q.subjectFull) + 1);
      }
      if (q.hasImageHint) imageCount += 1;
    }

    dom.yearFilters.innerHTML = YEARS.map((year) => {
      const count = yearCounts.get(year) || 0;
      const disabled = count === 0;
      if (disabled) {
        state.selectedYears.delete(year);
      }
      return `
        <label class="checkbox-item ${disabled ? 'disabled' : ''}">
          <input
            type="checkbox"
            class="year-checkbox"
            value="${year}"
            ${!disabled && state.selectedYears.has(year) ? 'checked' : ''}
            ${disabled ? 'disabled' : ''}
          />
          <span>${year} 年</span>
          <span class="count-pill">${count}</span>
        </label>
      `;
    }).join('');

    dom.subjectFilters.innerHTML = SUBJECTS.map((subj) => {
      const count = subjectCounts.get(subj.full) || 0;
      const disabled = count === 0;
      return `
        <label class="checkbox-item ${disabled ? 'disabled' : ''}">
          <input
            type="checkbox"
            class="subject-checkbox"
            value="${escapeHtml(subj.full)}"
            ${!disabled && state.selectedSubjects.has(subj.full) ? 'checked' : ''}
            ${disabled ? 'disabled' : ''}
          />
          <span>${escapeHtml(subj.full)}</span>
          <span class="count-pill">${count}</span>
        </label>
      `;
    }).join('');

    dom.countWithImage.textContent = String(imageCount);
    updateBookmarkCountBadge();
  }

  function updateBookmarkCountBadge() {
    dom.countBookmarked.textContent = String(state.bookmarks.size);
  }

  function applyFilters({ resetPage = true } = {}) {
    const matchers = state.searchTerms;

    state.filteredQuestions = state.questions.filter((q) => {
      if (!state.selectedYears.has(q.year)) return false;
      if (!state.selectedSubjects.has(q.subjectFull)) return false;
      if (state.onlyBookmarked && !state.bookmarks.has(q.id)) return false;
      if (state.onlyWithImage && !q.hasImageHint) return false;

      if (matchers.length > 0) {
        const allTermsMatched = matchers.every((matcher) =>
          q.searchableChunks.some((chunk) =>
            matcher.isWordBoundary
              ? matcher.testRegex.test(chunk)
              : chunk.includes(matcher.term)
          )
        );
        if (!allTermsMatched) return false;
      }

      return true;
    });

    if (resetPage) {
      state.currentPage = 1;
    } else {
      const totalPages = Math.max(1, Math.ceil(state.filteredQuestions.length / state.pageSize));
      if (state.currentPage > totalPages) {
        state.currentPage = totalPages;
      }
    }

    renderResults();
  }

  /* =========================================================
     Rendering: Question Cards, Pagination, Scoreboard
     ========================================================= */

  function updateScoreboard() {
    const isPractice = state.mode === 'practice';
    dom.practiceScoreboard.classList.toggle('hidden', !isPractice);
    if (!isPractice) return;

    const answeredCount = state.practiceResponses.size;
    let correctCount = 0;
    for (const resp of state.practiceResponses.values()) {
      if (resp.isCorrect) correctCount += 1;
    }

    const accuracy = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
    dom.statAnswered.textContent = String(answeredCount);
    dom.statCorrect.textContent = String(correctCount);
    dom.statAccuracy.textContent = `${accuracy}%`;
    dom.scoreboardProgressFill.style.width = `${accuracy}%`;
  }

  function renderTagsSection(q) {
    if (q.concepts.length === 0 && q.keywords.length === 0) {
      return '';
    }

    const conceptsHtml = q.concepts.length
      ? `
        <div class="tag-row">
          <span class="tag-row-label">考點概念</span>
          ${q.concepts
            .map(
              (c) =>
                `<button type="button" class="tag-chip concept" data-tag-search="${escapeHtml(c)}" title="點擊搜尋此考點">${highlightText(c, state.searchTerms)}</button>`
            )
            .join('')}
        </div>
      `
      : '';

    const keywordsHtml = q.keywords.length
      ? `
        <div class="tag-row">
          <span class="tag-row-label">關鍵字</span>
          ${q.keywords
            .map(
              (k) =>
                `<button type="button" class="tag-chip keyword" data-tag-search="${escapeHtml(k)}" title="點擊搜尋此關鍵字">${highlightText(k, state.searchTerms)}</button>`
            )
            .join('')}
        </div>
      `
      : '';

    return `<div class="tags-section">${conceptsHtml}${keywordsHtml}</div>`;
  }

  function renderQuestionCard(q) {
    const isBookmarked = state.bookmarks.has(q.id);
    const isReading = state.mode === 'reading';
    const response = state.practiceResponses.get(q.id);
    const isPeeked = state.peekedIds.has(q.id);
    const showSolution = isReading || Boolean(response) || isPeeked;
    const { isBonus, correctSet, display } = q.parsedAnswer;

    const imageBlockHtml = q.hasImageHint
      ? `
        <div class="question-image-wrap">
          <button
            type="button"
            class="question-image-btn"
            data-lightbox-src="images/${encodeURIComponent(q.id)}.png"
            data-lightbox-caption="${escapeHtml(`${q.id}（${q.year}年 ${q.subjectFull} 第${q.question_number}題）`)}"
            title="點擊放大檢視圖片"
          >
            <img
              class="question-image"
              src="images/${encodeURIComponent(q.id)}.png"
              alt="${escapeHtml(`${q.id} 題目附圖`)}"
              loading="lazy"
            />
            <span class="image-hint-caption">🔍 點擊圖片可放大檢視細節</span>
          </button>
          <div class="image-missing-badge hidden">
            📷 本題原卷附有圖片（尚未補圖），建議搭配考選部原題本對照
          </div>
        </div>
      `
      : '';

    const optionsHtml = OPTION_KEYS.map((key) => {
      const optText = q.options[key] ?? '';
      let stateClass = '';

      if (showSolution) {
        if (correctSet.has(key)) {
          stateClass = 'is-correct';
        } else if (isBonus && response && response.selected === key) {
          stateClass = 'is-correct';
        } else if (response && response.selected === key && !response.isCorrect) {
          stateClass = 'is-wrong';
        }
      }

      const highlightedOpt = highlightText(optText, state.searchTerms);

      if (isReading) {
        return `
          <div class="option-item ${stateClass}">
            <span class="option-key">(${key})</span>
            <span class="option-text">${highlightedOpt}</span>
          </div>
        `;
      }

      const disabledAttr = response || isPeeked ? 'disabled' : '';
      return `
        <button
          type="button"
          class="option-item ${stateClass}"
          data-action="answer"
          data-qid="${escapeHtml(q.id)}"
          data-opt="${key}"
          ${disabledAttr}
        >
          <span class="option-key">(${key})</span>
          <span class="option-text">${highlightedOpt}</span>
        </button>
      `;
    }).join('');

    let footerHtml = '';
    if (isReading) {
      const badgeHtml = isBonus
        ? `<span class="answer-badge bonus">ℹ️ 本題考選部${escapeHtml(display)}</span>`
        : `<span class="answer-badge correct">✓ 正確答案：${escapeHtml(display)}</span>`;

      footerHtml = `
        <div class="card-footer">
          <div class="answer-row">${badgeHtml}</div>
          ${renderTagsSection(q)}
        </div>
      `;
    } else if (response) {
      let badgeHtml = '';
      let wrongCtaHtml = '';
      if (isBonus) {
        badgeHtml = `<span class="answer-badge bonus">✓ 本題考選部${escapeHtml(display)}</span>`;
      } else if (response.isCorrect) {
        badgeHtml = `<span class="answer-badge correct">✓ 答對了！（正確答案：${escapeHtml(display)}）</span>`;
      } else {
        badgeHtml = `<span class="answer-badge wrong">✗ 答錯，正確答案為 ${escapeHtml(display)}</span>`;
        if (!isBookmarked) {
          wrongCtaHtml = `
            <button type="button" class="wrong-bookmark-cta" data-action="add-wrong-bookmark" data-qid="${escapeHtml(q.id)}">
              ★ 加入錯題收藏
            </button>
          `;
        }
      }

      footerHtml = `
        <div class="card-footer">
          <div class="answer-row">
            ${badgeHtml}
            ${wrongCtaHtml}
          </div>
          ${renderTagsSection(q)}
        </div>
      `;
    } else if (isPeeked) {
      const badgeHtml = isBonus
        ? `<span class="answer-badge bonus">ℹ️ 本題考選部${escapeHtml(display)}</span>`
        : `<span class="answer-badge correct">👀 正確答案：${escapeHtml(display)}（未計入作答成績）</span>`;

      footerHtml = `
        <div class="card-footer">
          <div class="answer-row">${badgeHtml}</div>
          ${renderTagsSection(q)}
        </div>
      `;
    } else {
      footerHtml = `
        <div class="card-footer">
          <div class="answer-row">
            <span style="font-size: 0.84rem; color: var(--text-muted);">請選擇一個選項作答</span>
            <button type="button" class="peek-btn" data-action="peek" data-qid="${escapeHtml(q.id)}">
              👁️ 偷看答案
            </button>
          </div>
        </div>
      `;
    }

    return `
      <article class="question-card" data-qid="${escapeHtml(q.id)}">
        <div class="card-header">
          <div class="card-meta">
            <span class="meta-badge year-badge">${escapeHtml(q.year)} 年</span>
            <span class="meta-badge">${escapeHtml(q.subjectFull)}</span>
            ${q.question_number !== '' ? `<span class="meta-badge">第 ${escapeHtml(q.question_number)} 題</span>` : ''}
            <span class="meta-id">${highlightText(q.id, state.searchTerms)}</span>
          </div>
          <button
            type="button"
            class="bookmark-btn ${isBookmarked ? 'bookmarked' : ''}"
            data-action="bookmark"
            data-qid="${escapeHtml(q.id)}"
            aria-pressed="${isBookmarked}"
          >
            ${isBookmarked ? '★ 已收藏' : '☆ 收藏'}
          </button>
        </div>

        <h3 class="question-stem">${highlightText(q.question, state.searchTerms)}</h3>
        ${imageBlockHtml}
        <div class="options-list">${optionsHtml}</div>
        ${footerHtml}
      </article>
    `;
  }

  function renderPagination(totalItems) {
    const totalPages = Math.ceil(totalItems / state.pageSize);
    if (totalPages <= 1) {
      dom.pagination.classList.add('hidden');
      dom.pagination.innerHTML = '';
      return;
    }

    dom.pagination.classList.remove('hidden');
    const current = state.currentPage;
    const pages = [];

    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (current > 3) pages.push('...');
      const start = Math.max(2, current - 1);
      const end = Math.min(totalPages - 1, current + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (current < totalPages - 2) pages.push('...');
      pages.push(totalPages);
    }

    const parts = [
      `<button type="button" class="page-btn" data-page="${current - 1}" ${current === 1 ? 'disabled' : ''}>上一頁</button>`,
    ];

    for (const p of pages) {
      if (p === '...') {
        parts.push('<span class="page-ellipsis">…</span>');
      } else {
        parts.push(
          `<button type="button" class="page-btn ${p === current ? 'active' : ''}" data-page="${p}">${p}</button>`
        );
      }
    }

    parts.push(
      `<button type="button" class="page-btn" data-page="${current + 1}" ${current === totalPages ? 'disabled' : ''}>下一頁</button>`
    );

    dom.pagination.innerHTML = parts.join('');
  }

  function attachImageFallbackHandlers() {
    const imgs = dom.questionList.querySelectorAll('.question-image');
    imgs.forEach((img) => {
      img.addEventListener('error', () => {
        const btn = img.closest('.question-image-btn');
        const wrap = img.closest('.question-image-wrap');
        if (btn) btn.classList.add('hidden');
        const missingBadge = wrap ? wrap.querySelector('.image-missing-badge') : null;
        if (missingBadge) missingBadge.classList.remove('hidden');
      });
    });
  }

  function renderResults() {
    const total = state.filteredQuestions.length;
    dom.resultsSummary.textContent = `共找到 ${total} 題（符合目前篩選條件）`;

    if (total === 0) {
      dom.questionList.innerHTML = `
        <div class="empty-state">
          <p style="margin: 0 0 0.5rem; font-size: 1.05rem; font-weight: 700;">找不到符合條件的試題</p>
          <p style="margin: 0;">請嘗試調整關鍵字或放寬左側年度、科目與狀態篩選。</p>
        </div>
      `;
      renderPagination(0);
      updateScoreboard();
      return;
    }

    const startIdx = (state.currentPage - 1) * state.pageSize;
    const endIdx = Math.min(startIdx + state.pageSize, total);
    const pageSlice = state.filteredQuestions.slice(startIdx, endIdx);

    dom.questionList.innerHTML = pageSlice.map(renderQuestionCard).join('');
    attachImageFallbackHandlers();
    renderPagination(total);
    updateScoreboard();
  }

  /* =========================================================
     Interaction Handlers
     ========================================================= */

  function setSearchQuery(rawQuery) {
    state.searchQuery = rawQuery;
    dom.searchInput.value = rawQuery;
    dom.btnClearSearch.classList.toggle('hidden', rawQuery.trim() === '');
    state.searchTerms = buildSearchMatchers(rawQuery);
    applyFilters({ resetPage: true });
  }

  function setMode(nextMode) {
    if (nextMode !== 'reading' && nextMode !== 'practice') return;
    state.mode = nextMode;
    dom.btnModeReading.classList.toggle('active', nextMode === 'reading');
    dom.btnModePractice.classList.toggle('active', nextMode === 'practice');
    renderResults();
  }

  function toggleViewMode() {
    state.forceDesktop = !state.forceDesktop;
    document.body.classList.toggle('force-desktop', state.forceDesktop);
    if (state.forceDesktop) {
      dom.viewportMeta.setAttribute('content', 'width=1024');
      dom.btnViewToggle.textContent = '📱 手機版檢視';
    } else {
      dom.viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0');
      dom.btnViewToggle.textContent = '🖥️ 電腦版檢視';
    }
  }

  function openLightbox(src, caption) {
    dom.lightboxImg.src = src;
    dom.lightboxCaption.textContent = caption || '';
    dom.lightboxModal.classList.remove('hidden');
  }

  function closeLightbox() {
    dom.lightboxModal.classList.add('hidden');
    dom.lightboxImg.src = '';
  }

  function toggleBookmark(qid, forceAdd = false) {
    if (forceAdd) {
      state.bookmarks.add(qid);
    } else if (state.bookmarks.has(qid)) {
      state.bookmarks.delete(qid);
    } else {
      state.bookmarks.add(qid);
    }
    saveBookmarks();
    updateBookmarkCountBadge();

    if (state.onlyBookmarked) {
      applyFilters({ resetPage: false });
    } else {
      renderResults();
    }
  }

  function bindEvents() {
    // Mode switch
    dom.btnModeReading.addEventListener('click', () => setMode('reading'));
    dom.btnModePractice.addEventListener('click', () => setMode('practice'));

    // Themes
    dom.themeSwatches.forEach((btn) => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.themeValue));
    });
    dom.themeSelect.addEventListener('change', (e) => applyTheme(e.target.value));

    // Desktop / Mobile view toggle
    dom.btnViewToggle.addEventListener('click', toggleViewMode);

    // Search with 200ms debounce
    const debouncedSearch = debounce((val) => {
      state.searchTerms = buildSearchMatchers(val);
      applyFilters({ resetPage: true });
    }, 200);

    dom.searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      state.searchQuery = val;
      dom.btnClearSearch.classList.toggle('hidden', val.trim() === '');
      debouncedSearch(val);
    });

    dom.btnClearSearch.addEventListener('click', () => {
      setSearchQuery('');
      dom.searchInput.focus();
    });

    // Reset practice
    dom.btnResetPractice.addEventListener('click', () => {
      state.practiceResponses.clear();
      state.peekedIds.clear();
      renderResults();
    });

    // Mobile filter drawer
    dom.btnToggleFilters.addEventListener('click', () => {
      const isOpen = dom.filterSidebar.classList.toggle('open');
      dom.btnToggleFilters.setAttribute('aria-expanded', String(isOpen));
      dom.mobileFilterArrow.textContent = isOpen ? '▲' : '▼';
    });

    // Year checkboxes & quick actions
    dom.yearFilters.addEventListener('change', (e) => {
      if (!e.target.classList.contains('year-checkbox')) return;
      if (e.target.checked) {
        state.selectedYears.add(e.target.value);
      } else {
        state.selectedYears.delete(e.target.value);
      }
      applyFilters({ resetPage: true });
    });

    dom.btnYearAll.addEventListener('click', () => {
      dom.yearFilters.querySelectorAll('.year-checkbox:not(:disabled)').forEach((cb) => {
        cb.checked = true;
        state.selectedYears.add(cb.value);
      });
      applyFilters({ resetPage: true });
    });

    dom.btnYearNone.addEventListener('click', () => {
      dom.yearFilters.querySelectorAll('.year-checkbox').forEach((cb) => {
        cb.checked = false;
      });
      state.selectedYears.clear();
      applyFilters({ resetPage: true });
    });

    // Subject checkboxes & quick actions
    dom.subjectFilters.addEventListener('change', (e) => {
      if (!e.target.classList.contains('subject-checkbox')) return;
      if (e.target.checked) {
        state.selectedSubjects.add(e.target.value);
      } else {
        state.selectedSubjects.delete(e.target.value);
      }
      applyFilters({ resetPage: true });
    });

    dom.btnSubjectAll.addEventListener('click', () => {
      dom.subjectFilters.querySelectorAll('.subject-checkbox:not(:disabled)').forEach((cb) => {
        cb.checked = true;
        state.selectedSubjects.add(cb.value);
      });
      applyFilters({ resetPage: true });
    });

    dom.btnSubjectNone.addEventListener('click', () => {
      dom.subjectFilters.querySelectorAll('.subject-checkbox').forEach((cb) => {
        cb.checked = false;
      });
      state.selectedSubjects.clear();
      applyFilters({ resetPage: true });
    });

    // Status checkboxes
    dom.filterBookmarked.addEventListener('change', (e) => {
      state.onlyBookmarked = e.target.checked;
      applyFilters({ resetPage: true });
    });

    dom.filterWithImage.addEventListener('change', (e) => {
      state.onlyWithImage = e.target.checked;
      applyFilters({ resetPage: true });
    });

    // Reset all filters
    dom.btnResetFilters.addEventListener('click', () => {
      state.selectedYears.clear();
      dom.yearFilters.querySelectorAll('.year-checkbox:not(:disabled)').forEach((cb) => {
        cb.checked = true;
        state.selectedYears.add(cb.value);
      });

      state.selectedSubjects.clear();
      dom.subjectFilters.querySelectorAll('.subject-checkbox:not(:disabled)').forEach((cb) => {
        cb.checked = true;
        state.selectedSubjects.add(cb.value);
      });

      state.onlyBookmarked = false;
      state.onlyWithImage = false;
      dom.filterBookmarked.checked = false;
      dom.filterWithImage.checked = false;
      setSearchQuery('');
    });

    // Page size
    dom.pageSizeSelect.addEventListener('change', (e) => {
      const nextSize = Number(e.target.value);
      state.pageSize = nextSize === 50 ? 50 : 20;
      state.currentPage = 1;
      renderResults();
    });

    // Pagination clicks
    dom.pagination.addEventListener('click', (e) => {
      const btn = e.target.closest('.page-btn');
      if (!btn || btn.disabled) return;
      const targetPage = Number(btn.dataset.page);
      if (!Number.isFinite(targetPage) || targetPage === state.currentPage) return;
      state.currentPage = targetPage;
      renderResults();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Question list event delegation
    dom.questionList.addEventListener('click', (e) => {
      const imgBtn = e.target.closest('.question-image-btn');
      if (imgBtn) {
        openLightbox(imgBtn.dataset.lightboxSrc, imgBtn.dataset.lightboxCaption);
        return;
      }

      const tagBtn = e.target.closest('[data-tag-search]');
      if (tagBtn) {
        setSearchQuery(tagBtn.dataset.tagSearch);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;

      const action = actionEl.dataset.action;
      const qid = actionEl.dataset.qid;

      if (action === 'bookmark') {
        toggleBookmark(qid, false);
      } else if (action === 'add-wrong-bookmark') {
        toggleBookmark(qid, true);
      } else if (action === 'peek') {
        state.peekedIds.add(qid);
        renderResults();
      } else if (action === 'answer') {
        if (state.practiceResponses.has(qid) || state.peekedIds.has(qid)) return;
        const q = state.questions.find((item) => item.id === qid);
        if (!q) return;
        const selected = actionEl.dataset.opt;
        const isCorrect =
          q.parsedAnswer.isBonus || q.parsedAnswer.correctSet.has(selected);
        state.practiceResponses.set(qid, { selected, isCorrect });
        renderResults();
      }
    });

    // Lightbox close events
    dom.lightboxClose.addEventListener('click', closeLightbox);
    dom.lightboxBackdrop.addEventListener('click', closeLightbox);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !dom.lightboxModal.classList.contains('hidden')) {
        closeLightbox();
      }
    });
  }

  /* =========================================================
     Bootstrap
     ========================================================= */

  async function init() {
    applyTheme(loadTheme());
    state.bookmarks = new Set(loadStorageArray(STORAGE_KEYS.BOOKMARKS).map(String));
    bindEvents();

    try {
      await loadAndMergeData();
      buildFilterControls();
      applyFilters({ resetPage: true });
    } catch (err) {
      console.error(err);
      showErrorBanner(err && err.message ? err.message : String(err));
    }
  }

  init();
})();
