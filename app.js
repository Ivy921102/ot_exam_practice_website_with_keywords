(() => {
  'use strict';

  const STORAGE_KEYS = {
    BOOKMARKS: 'ot_exam_bookmarks',
    THEME: 'ot_exam_theme',
    HISTORY: 'ot_exam_learning_history',
  };

  // 依草圖順序由新到舊排列（115 ~ 111）
  const YEARS = ['115', '114', '113', '112', '111'];
  const SUBJECTS = [
    { full: '生理障礙職能治療學', short: '生理' },
    { full: '心理障礙職能治療學', short: '心理' },
    { full: '小兒職能治療學', short: '小兒' },
  ];
  const IMAGE_KEYWORDS = ['如圖', '附圖', '下圖', '圖示'];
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
    randomSingleId: null, // 若不為 null，代表目前處於「隨機抽題」單題檢視
    bookmarks: new Set(),
    practiceResponses: new Map(), // 本次練習作答紀錄 id -> { selected, isCorrect }
    learningHistory: {}, // 累計學習記錄 id -> { selected, isCorrect, subjectFull, year, timestamp }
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
    btnSearchSubmit: document.getElementById('btn-search-submit'),
    // Dropdowns
    subjectDropdown: document.getElementById('subject-dropdown'),
    subjectDropdownBtn: document.getElementById('subject-dropdown-btn'),
    subjectDropdownLabel: document.getElementById('subject-dropdown-label'),
    subjectDropdownMenu: document.getElementById('subject-dropdown-menu'),
    subjectFilters: document.getElementById('subject-filters'),
    btnSubjectAll: document.getElementById('btn-subject-all'),
    btnSubjectNone: document.getElementById('btn-subject-none'),
    yearDropdown: document.getElementById('year-dropdown'),
    yearDropdownBtn: document.getElementById('year-dropdown-btn'),
    yearDropdownLabel: document.getElementById('year-dropdown-label'),
    yearDropdownMenu: document.getElementById('year-dropdown-menu'),
    yearFilters: document.getElementById('year-filters'),
    btnYearAll: document.getElementById('btn-year-all'),
    btnYearNone: document.getElementById('btn-year-none'),
    filterWithImage: document.getElementById('filter-with-image'),
    countWithImage: document.getElementById('count-with-image'),
    btnResetFilters: document.getElementById('btn-reset-filters'),
    // Scoreboard
    practiceScoreboard: document.getElementById('practice-scoreboard'),
    statAnswered: document.getElementById('stat-answered'),
    statCorrect: document.getElementById('stat-correct'),
    statAccuracy: document.getElementById('stat-accuracy'),
    scoreboardProgressFill: document.getElementById('scoreboard-progress-fill'),
    btnResetPractice: document.getElementById('btn-reset-practice'),
    // Left Stats Panel
    statsTotalCount: document.getElementById('stats-total-count'),
    yearBreakdownList: document.getElementById('year-breakdown-list'),
    btnShowAllYears: document.getElementById('btn-show-all-years'),
    // Center Main Content
    errorBanner: document.getElementById('error-banner'),
    activeViewBanner: document.getElementById('active-view-banner'),
    activeViewText: document.getElementById('active-view-text'),
    btnExitSpecialView: document.getElementById('btn-exit-special-view'),
    resultsSummary: document.getElementById('results-summary'),
    pageSizeSelect: document.getElementById('page-size-select'),
    questionList: document.getElementById('question-list'),
    pagination: document.getElementById('pagination'),
    // Right Tools Panel
    btnToolRandom: document.getElementById('btn-tool-random'),
    btnToolBookmarks: document.getElementById('btn-tool-bookmarks'),
    countBookmarked: document.getElementById('count-bookmarked'),
    btnToolHistory: document.getElementById('btn-tool-history'),
    // History Modal
    historyModal: document.getElementById('history-modal'),
    historyModalBackdrop: document.getElementById('history-modal-backdrop'),
    historyModalClose: document.getElementById('history-modal-close'),
    historyModalBody: document.getElementById('history-modal-body'),
    btnClearHistory: document.getElementById('btn-clear-history'),
    btnCloseHistoryFooter: document.getElementById('btn-close-history-footer'),
    // Lightbox Modal
    lightboxModal: document.getElementById('lightbox-modal'),
    lightboxBackdrop: document.getElementById('lightbox-backdrop'),
    lightboxClose: document.getElementById('lightbox-close'),
    lightboxImg: document.getElementById('lightbox-img'),
    lightboxCaption: document.getElementById('lightbox-caption'),
  };

  /* =========================================================
     Utilities: Storage, Escaping, Word-Boundary Highlighting
     ========================================================= */

  function loadStorageJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  function saveBookmarks() {
    try {
      localStorage.setItem(
        STORAGE_KEYS.BOOKMARKS,
        JSON.stringify(Array.from(state.bookmarks))
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function saveLearningHistory() {
    try {
      localStorage.setItem(
        STORAGE_KEYS.HISTORY,
        JSON.stringify(state.learningHistory)
      );
    } catch {
      // Ignore storage quota errors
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
    return str.replace(/[.*+?^${}()|[\]\]/g, '\$&');
  }

  /**
   * 純英數關鍵字（如 sci、cp）使用單字邊界比對（sci），
   * 避免 sci 誤抓 interdisciplinary；中文詞彙則使用包含比對。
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
    if (!raw || raw.includes('一律給分') || raw.includes('送分') || raw.includes('均給分')) {
      return {
        isBonus: true,
        correctKeys: [],
        correctSet: new Set(),
        display: raw || '一律給分',
      };
    }

    const matches = raw.toUpperCase().match(/[ABCD]/g) || [];
    const uniqueKeys = Array.from(new Set(matches));
    return {
      isBonus: false,
      correctKeys: uniqueKeys,
      correctSet: new Set(uniqueKeys),
      display: uniqueKeys.join('、') || raw,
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
    const response = await fetch(url);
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

  async function loadAndMergeData() {
    const [questionsRaw, kwRaw] = await Promise.all([
      fetchJsonStrict('data/questions.json'),
      fetchJsonStrict('data/kw.ot.json').catch((err) => {
        if (err.message.includes('JSON 格式解析失敗')) {
          throw err;
        }
        return [];
      }),
    ]);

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
        hasImageHint: hasImageKeyword(questionText),
        searchableChunks,
      };
    });
  }

  /* =========================================================
     Dropdown Controls & Multi-Dimensional Filtering
     ========================================================= */

  function updateDropdownTriggerLabels() {
    // Subject label
    const availableSubjects = SUBJECTS.filter((s) =>
      dom.subjectFilters.querySelector(`input[value="${s.full}"]:not(:disabled)`)
    );
    if (state.selectedSubjects.size === 0) {
      dom.subjectDropdownLabel.textContent = '請選擇科目（0）';
    } else if (state.selectedSubjects.size === availableSubjects.length) {
      dom.subjectDropdownLabel.textContent = `全部科目（${state.selectedSubjects.size}）`;
    } else {
      const shorts = SUBJECTS.filter((s) => state.selectedSubjects.has(s.full)).map((s) => s.short);
      dom.subjectDropdownLabel.textContent = shorts.join('、');
    }

    // Year label
    const availableYears = YEARS.filter((y) =>
      dom.yearFilters.querySelector(`input[value="${y}"]:not(:disabled)`)
    );
    if (state.selectedYears.size === 0) {
      dom.yearDropdownLabel.textContent = '請選擇年度（0）';
    } else if (state.selectedYears.size === availableYears.length) {
      dom.yearDropdownLabel.textContent = `全部年度（${state.selectedYears.size}）`;
    } else {
      const sorted = YEARS.filter((y) => state.selectedYears.has(y));
      dom.yearDropdownLabel.textContent = sorted.map((y) => `${y}年`).join('、');
    }
  }

  function syncFilterCheckboxesFromState() {
    dom.yearFilters.querySelectorAll('.year-checkbox').forEach((cb) => {
      cb.checked = state.selectedYears.has(cb.value);
    });
    dom.subjectFilters.querySelectorAll('.subject-checkbox').forEach((cb) => {
      cb.checked = state.selectedSubjects.has(cb.value);
    });
    updateDropdownTriggerLabels();
  }

  function buildFilterControls() {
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
    updateDropdownTriggerLabels();
  }

  function updateBookmarkCountBadge() {
    dom.countBookmarked.textContent = String(state.bookmarks.size);
  }

  function matchesSearchAndNonYearFilters(q) {
    if (!state.selectedSubjects.has(q.subjectFull)) return false;
    if (state.onlyBookmarked && !state.bookmarks.has(q.id)) return false;
    if (state.onlyWithImage && !q.hasImageHint) return false;

    const matchers = state.searchTerms;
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
  }

  function applyFilters({ resetPage = true } = {}) {
    // 1. 計算符合「關鍵字＋科目＋收藏/附圖條件」的題目，用於左側欄各年度筆數統計
    const basePool = state.questions.filter(matchesSearchAndNonYearFilters);
    const breakdownCounts = new Map(YEARS.map((y) => [y, 0]));
    for (const q of basePool) {
      if (breakdownCounts.has(q.year)) {
        breakdownCounts.set(q.year, breakdownCounts.get(q.year) + 1);
      }
    }

    // 2. 再套用「已勾選年度」過濾出最終題目列表
    let finalPool = basePool.filter((q) => state.selectedYears.has(q.year));

    // 若處於單題隨機抽題檢視模式
    if (state.randomSingleId) {
      const picked = state.questions.find((q) => q.id === state.randomSingleId);
      finalPool = picked ? [picked] : [];
    }

    state.filteredQuestions = finalPool;

    if (resetPage) {
      state.currentPage = 1;
    } else {
      const totalPages = Math.max(1, Math.ceil(state.filteredQuestions.length / state.pageSize));
      if (state.currentPage > totalPages) {
        state.currentPage = totalPages;
      }
    }

    renderLeftStatsPanel(finalPool.length, breakdownCounts);
    updateSpecialViewBanner();
    renderResults();
  }

  /* =========================================================
     Rendering: Left Stats, Center Cards, Right Tools, Modals
     ========================================================= */

  function renderLeftStatsPanel(currentTotal, breakdownCounts) {
    dom.statsTotalCount.textContent = String(currentTotal);

    const isSingleYearFocused = state.selectedYears.size === 1;
    const focusedYear = isSingleYearFocused ? Array.from(state.selectedYears)[0] : null;

    dom.yearBreakdownList.innerHTML = YEARS.map((year) => {
      const count = breakdownCounts.get(year) || 0;
      const isFocused = focusedYear === year;
      return `
        <button
          type="button"
          class="year-stat-btn ${count === 0 ? 'zero-count' : ''} ${isFocused ? 'active-year-focus' : ''}"
          data-focus-year="${year}"
          title="點擊只檢視 ${year} 年搜尋結果"
        >
          <span>${year}年</span>
          <span>${count} 筆</span>
        </button>
      `;
    }).join('');

    dom.btnShowAllYears.classList.toggle('hidden', !isSingleYearFocused);
  }

  function updateSpecialViewBanner() {
    dom.btnToolBookmarks.classList.toggle('active-tool', state.onlyBookmarked);
    dom.btnToolRandom.classList.toggle('active-tool', Boolean(state.randomSingleId));

    if (state.randomSingleId) {
      dom.activeViewBanner.classList.remove('hidden');
      dom.activeViewText.textContent = `🎲 目前為「隨機抽題」檢視（題號：${state.randomSingleId}）`;
    } else if (state.onlyBookmarked) {
      dom.activeViewBanner.classList.remove('hidden');
      dom.activeViewText.textContent = `♡ 目前僅顯示「我的收藏」題目（共 ${state.bookmarks.size} 題）`;
    } else {
      dom.activeViewBanner.classList.add('hidden');
    }
  }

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
        if (isBonus || correctSet.has(key)) {
          stateClass = 'is-correct';
        } else if (response && response.selected === key && !response.isCorrect) {
          stateClass = 'is-wrong';
        }
      }

      const highlightedOpt = highlightText(optText, state.searchTerms);

      if (isReading) {
        return `
          <div class="option-item ${stateClass}">
            <span class="option-radio-dot" aria-hidden="true"></span>
            <span class="option-key">${key}.</span>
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
          <span class="option-radio-dot" aria-hidden="true"></span>
          <span class="option-key">${key}.</span>
          <span class="option-text">${highlightedOpt}</span>
        </button>
      `;
    }).join('');

    let footerHtml = '';
    if (isReading) {
      const answerLineHtml = isBonus
        ? `<span class="answer-text-plain">正確答案：本題考選部${escapeHtml(display)}</span>`
        : `<span class="answer-text-plain">正確答案：${escapeHtml(display)}</span>`;

      footerHtml = `
        <div class="card-footer">
          <div class="answer-row">${answerLineHtml}</div>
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
        badgeHtml = `<span class="answer-badge wrong">✗ 答錯，正確答案：${escapeHtml(display)}</span>`;
        if (!isBookmarked) {
          wrongCtaHtml = `
            <button type="button" class="wrong-bookmark-cta" data-action="add-wrong-bookmark" data-qid="${escapeHtml(q.id)}">
              ♥ 加入錯題收藏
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
            <span style="font-size: 0.85rem; color: var(--text-muted);">點擊上方選項進行作答</span>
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
            <span class="meta-title-text">${escapeHtml(q.year)}年 ${escapeHtml(q.subjectFull)}</span>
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
            ${isBookmarked ? '♥ 已收藏' : '♡ 加入收藏'}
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
    dom.resultsSummary.textContent = `目前顯示共 ${total} 題`;

    if (total === 0) {
      dom.questionList.innerHTML = `
        <div class="empty-state">
          <p style="margin: 0 0 0.5rem; font-size: 1.05rem; font-weight: 700;">找不到符合條件的試題</p>
          <p style="margin: 0;">請嘗試調整關鍵字或放寬上方科目、年度篩選條件。</p>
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
     Right Tools: Random Pick & Learning History Modal
     ========================================================= */

  function pickRandomQuestion() {
    // 優先從目前篩選條件中抽題；若目前無符合題目則從全題庫抽
    const pool =
      state.filteredQuestions.length > 0 && !state.randomSingleId
        ? state.filteredQuestions
        : state.questions.filter(matchesSearchAndNonYearFilters);
    const finalSource = pool.length > 0 ? pool : state.questions;
    if (finalSource.length === 0) return;

    const randomIndex = Math.floor(Math.random() * finalSource.length);
    state.randomSingleId = finalSource[randomIndex].id;
    applyFilters({ resetPage: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openHistoryModal() {
    const entries = Object.values(state.learningHistory);
    const totalAnswered = entries.length;
    const totalCorrect = entries.filter((e) => e.isCorrect).length;
    const accuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

    const subjectRowsHtml = SUBJECTS.map((subj) => {
      const subEntries = entries.filter((e) => e.subjectFull === subj.full);
      const subCorrect = subEntries.filter((e) => e.isCorrect).length;
      const subAcc = subEntries.length > 0 ? Math.round((subCorrect / subEntries.length) * 100) : 0;
      return `
        <div class="history-subject-row">
          <span>${escapeHtml(subj.full)}</span>
          <span>答對 ${subCorrect} / ${subEntries.length} 題（${subAcc}%）</span>
        </div>
      `;
    }).join('');

    dom.historyModalBody.innerHTML = `
      <div class="history-summary-grid">
        <div class="history-kpi-card">
          <span class="history-kpi-value">${totalAnswered}</span>
          <span class="history-kpi-label">累計作答題數</span>
        </div>
        <div class="history-kpi-card">
          <span class="history-kpi-value">${totalCorrect}</span>
          <span class="history-kpi-label">累計答對題數</span>
        </div>
        <div class="history-kpi-card">
          <span class="history-kpi-value">${accuracy}%</span>
          <span class="history-kpi-label">整體正確率</span>
        </div>
      </div>

      <div>
        <div style="font-size: 0.9rem; font-weight: 700; margin-bottom: 0.45rem;">各科目作答表現</div>
        <div class="history-subject-list">${subjectRowsHtml}</div>
      </div>

      <div style="font-size: 0.84rem; color: var(--text-muted);">
        目前收藏題數：<strong>${state.bookmarks.size}</strong> 題（資料自動保存於本機瀏覽器）
      </div>
    `;

    dom.historyModal.classList.remove('hidden');
  }

  function closeHistoryModal() {
    dom.historyModal.classList.add('hidden');
  }

  /* =========================================================
     Interaction Handlers
     ========================================================= */

  function setSearchQuery(rawQuery) {
    state.randomSingleId = null;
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

  function closeAllDropdowns() {
    dom.subjectDropdownMenu.classList.add('hidden');
    dom.subjectDropdownBtn.setAttribute('aria-expanded', 'false');
    dom.yearDropdownMenu.classList.add('hidden');
    dom.yearDropdownBtn.setAttribute('aria-expanded', 'false');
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

    // Search input (200ms debounce) + explicit Search button + Enter key
    const debouncedSearch = debounce((val) => {
      state.randomSingleId = null;
      state.searchTerms = buildSearchMatchers(val);
      applyFilters({ resetPage: true });
    }, 200);

    dom.searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      state.searchQuery = val;
      dom.btnClearSearch.classList.toggle('hidden', val.trim() === '');
      debouncedSearch(val);
    });

    dom.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        setSearchQuery(dom.searchInput.value);
      }
    });

    dom.btnSearchSubmit.addEventListener('click', () => {
      setSearchQuery(dom.searchInput.value);
    });

    dom.btnClearSearch.addEventListener('click', () => {
      setSearchQuery('');
      dom.searchInput.focus();
    });

    // Dropdown toggles
    dom.subjectDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = dom.subjectDropdownMenu.classList.contains('hidden');
      closeAllDropdowns();
      if (willOpen) {
        dom.subjectDropdownMenu.classList.remove('hidden');
        dom.subjectDropdownBtn.setAttribute('aria-expanded', 'true');
      }
    });

    dom.yearDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = dom.yearDropdownMenu.classList.contains('hidden');
      closeAllDropdowns();
      if (willOpen) {
        dom.yearDropdownMenu.classList.remove('hidden');
        dom.yearDropdownBtn.setAttribute('aria-expanded', 'true');
      }
    });

    dom.subjectDropdownMenu.addEventListener('click', (e) => e.stopPropagation());
    dom.yearDropdownMenu.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', closeAllDropdowns);

    // Year checkboxes & quick actions
    dom.yearFilters.addEventListener('change', (e) => {
      if (!e.target.classList.contains('year-checkbox')) return;
      state.randomSingleId = null;
      if (e.target.checked) {
        state.selectedYears.add(e.target.value);
      } else {
        state.selectedYears.delete(e.target.value);
      }
      updateDropdownTriggerLabels();
      applyFilters({ resetPage: true });
    });

    dom.btnYearAll.addEventListener('click', () => {
      state.randomSingleId = null;
      dom.yearFilters.querySelectorAll('.year-checkbox:not(:disabled)').forEach((cb) => {
        cb.checked = true;
        state.selectedYears.add(cb.value);
      });
      updateDropdownTriggerLabels();
      applyFilters({ resetPage: true });
    });

    dom.btnYearNone.addEventListener('click', () => {
      state.randomSingleId = null;
      dom.yearFilters.querySelectorAll('.year-checkbox').forEach((cb) => {
        cb.checked = false;
      });
      state.selectedYears.clear();
      updateDropdownTriggerLabels();
      applyFilters({ resetPage: true });
    });

    // Subject checkboxes & quick actions
    dom.subjectFilters.addEventListener('change', (e) => {
      if (!e.target.classList.contains('subject-checkbox')) return;
      state.randomSingleId = null;
      if (e.target.checked) {
        state.selectedSubjects.add(e.target.value);
      } else {
        state.selectedSubjects.delete(e.target.value);
      }
      updateDropdownTriggerLabels();
      applyFilters({ resetPage: true });
    });

    dom.btnSubjectAll.addEventListener('click', () => {
      state.randomSingleId = null;
      dom.subjectFilters.querySelectorAll('.subject-checkbox:not(:disabled)').forEach((cb) => {
        cb.checked = true;
        state.selectedSubjects.add(cb.value);
      });
      updateDropdownTriggerLabels();
      applyFilters({ resetPage: true });
    });

    dom.btnSubjectNone.addEventListener('click', () => {
      state.randomSingleId = null;
      dom.subjectFilters.querySelectorAll('.subject-checkbox').forEach((cb) => {
        cb.checked = false;
      });
      state.selectedSubjects.clear();
      updateDropdownTriggerLabels();
      applyFilters({ resetPage: true });
    });

    // Image filter checkbox
    dom.filterWithImage.addEventListener('change', (e) => {
      state.randomSingleId = null;
      state.onlyWithImage = e.target.checked;
      applyFilters({ resetPage: true });
    });

    // Reset all filters
    dom.btnResetFilters.addEventListener('click', () => {
      state.randomSingleId = null;
      state.onlyBookmarked = false;
      state.onlyWithImage = false;
      dom.filterWithImage.checked = false;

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

      updateDropdownTriggerLabels();
      setSearchQuery('');
    });

    // Left stats panel: click year to focus, or restore all years
    dom.yearBreakdownList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-focus-year]');
      if (!btn) return;
      const targetYear = btn.dataset.focusYear;
      state.randomSingleId = null;
      state.selectedYears.clear();
      state.selectedYears.add(targetYear);
      syncFilterCheckboxesFromState();
      applyFilters({ resetPage: true });
    });

    dom.btnShowAllYears.addEventListener('click', () => {
      state.randomSingleId = null;
      dom.yearFilters.querySelectorAll('.year-checkbox:not(:disabled)').forEach((cb) => {
        state.selectedYears.add(cb.value);
      });
      syncFilterCheckboxesFromState();
      applyFilters({ resetPage: true });
    });

    // Right tools panel actions
    dom.btnToolRandom.addEventListener('click', pickRandomQuestion);

    dom.btnToolBookmarks.addEventListener('click', () => {
      state.randomSingleId = null;
      state.onlyBookmarked = !state.onlyBookmarked;
      applyFilters({ resetPage: true });
    });

    dom.btnToolHistory.addEventListener('click', openHistoryModal);

    dom.btnExitSpecialView.addEventListener('click', () => {
      state.randomSingleId = null;
      state.onlyBookmarked = false;
      applyFilters({ resetPage: true });
    });

    // Reset practice session
    dom.btnResetPractice.addEventListener('click', () => {
      state.practiceResponses.clear();
      state.peekedIds.clear();
      renderResults();
    });

    // History modal events
    dom.historyModalClose.addEventListener('click', closeHistoryModal);
    dom.historyModalBackdrop.addEventListener('click', closeHistoryModal);
    dom.btnCloseHistoryFooter.addEventListener('click', closeHistoryModal);
    dom.btnClearHistory.addEventListener('click', () => {
      state.learningHistory = {};
      saveLearningHistory();
      openHistoryModal();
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

        // 同步寫入累計學習記錄
        state.learningHistory[qid] = {
          selected,
          isCorrect,
          subjectFull: q.subjectFull,
          year: q.year,
          timestamp: Date.now(),
        };
        saveLearningHistory();

        renderResults();
      }
    });

    // Lightbox close events
    dom.lightboxClose.addEventListener('click', closeLightbox);
    dom.lightboxBackdrop.addEventListener('click', closeLightbox);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!dom.lightboxModal.classList.contains('hidden')) closeLightbox();
        if (!dom.historyModal.classList.contains('hidden')) closeHistoryModal();
        closeAllDropdowns();
      }
    });
  }

  /* =========================================================
     Bootstrap
     ========================================================= */

  async function init() {
    applyTheme(loadTheme());
    const savedBookmarks = loadStorageJson(STORAGE_KEYS.BOOKMARKS, []);
    state.bookmarks = new Set(Array.isArray(savedBookmarks) ? savedBookmarks.map(String) : []);
    const savedHistory = loadStorageJson(STORAGE_KEYS.HISTORY, {});
    state.learningHistory =
      savedHistory && typeof savedHistory === 'object' && !Array.isArray(savedHistory)
        ? savedHistory
        : {};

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
