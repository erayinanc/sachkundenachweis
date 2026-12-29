(() => {
  "use strict";

  const RING_CIRCUMFERENCE = 2 * Math.PI * 58; // r = 58 in SVG
  const DISPLAY_LETTERS = ["A", "B", "C", "D", "E", "F"];

  const state = {
    view: "dashboard",
    studyMode: "smart", // "smart" | "failed" | "bookmarked" | "category"
    studyCategory: null,
    failedScope: "active", // "active" | "all"
    currentQuestion: null,
    currentProgress: null,
    currentOptionOrder: [],
    selectedOptions: new Set(),
    submitted: false,
    submitting: false,
    loadingNext: false,
    recentIds: [],
    imageCacheBust: Date.now(),
    settings: {
      mastery_target: 2,
      show_german: true,
      shuffle_options: true,
      ui_language: "de",
      exam_question_count: 30,
      exam_duration_minutes: 20,
      exam_pass_pct: 67,
    },
  };

  const examState = {
    active: false,
    grading: false,
    questions: [],
    optionOrders: {},
    answers: {},
    index: 0,
    durationSeconds: 1200,
    remainingSeconds: 1200,
    timerId: null,
    results: null,
    reviewFilter: "all",
  };

  // ==================== THEME CONTROLLER ====================
  function getPreferredTheme() {
    try {
      const saved = localStorage.getItem("sachkunde_theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch (_e) {}
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function applyTheme(theme) {
    const isDark = theme === "dark";
    if (isDark) {
      document.documentElement.dataset.theme = "dark";
    } else {
      delete document.documentElement.dataset.theme;
    }
    const icon = $("theme-toggle-icon");
    if (icon) icon.textContent = isDark ? "☀️" : "🌙";
    const darkToggle = $("setting-dark-theme");
    if (darkToggle) darkToggle.checked = isDark;
    try {
      localStorage.setItem("sachkunde_theme", theme);
    } catch (_e) {}
    if (window.AndroidTheme && typeof window.AndroidTheme.setDark === "function") {
      window.AndroidTheme.setDark(isDark);
    }
  }

  function toggleTheme() {
    const isDark = document.documentElement.dataset.theme === "dark";
    applyTheme(isDark ? "light" : "dark");
  }

  // ==================== DOM HELPERS ====================
  const $ = (id) => document.getElementById(id);
  const I18N = window.SACHKUNDE_I18N;

  function tr(key, vars) {
    return I18N ? I18N.t(state.settings.ui_language, key, vars) : key;
  }

  function catLabel(num, fallbackEn) {
    return I18N ? I18N.categoryName(state.settings.ui_language, num, fallbackEn) : fallbackEn;
  }

  function qLangParts(q) {
    if (I18N) return I18N.primarySecondaryQuestion(state.settings.ui_language, q);
    return {
      primaryText: q.question_text,
      secondaryText: q.question_text_de || "",
      primaryOpts: q.options || {},
      secondaryOpts: q.options_de || {},
    };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function pluralize(count, singular, plural = `${singular}s`) {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  function getOptionOrder(optionsObj) {
    const keys = Object.keys(optionsObj || {}).sort();
    if (!state.settings.shuffle_options || keys.length <= 1) {
      return keys;
    }
    const shuffled = [...keys];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  function mapCanonicalToDisplayLetters(canonicalLetters, optionOrder) {
    const order = optionOrder && optionOrder.length > 0 ? optionOrder : [...canonicalLetters].sort();
    return canonicalLetters
      .map((canonical) => {
        const idx = order.indexOf(canonical);
        return idx >= 0 ? DISPLAY_LETTERS[idx] || canonical : canonical;
      })
      .sort();
  }

  function bookmarkSvg() {
    return `
      <svg class="bookmark-icon" viewBox="0 0 24 24" width="15" height="15" fill="none"
           stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
      </svg>
    `;
  }

  async function apiFetch(url, options = {}) {
    const resp = await fetch(url, options);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  }

  // ==================== NAVIGATION ====================
  function switchView(viewName, opts = {}) {
    state.view = viewName;
    document.querySelectorAll(".view").forEach((el) => {
      el.classList.toggle("is-active", el.id === `view-${viewName}`);
    });
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.view === viewName);
    });
    const settingsBtn = $("btn-open-settings");
    if (settingsBtn) {
      settingsBtn.classList.toggle("is-active", viewName === "settings");
    }
    const infoBtn = $("btn-open-info");
    if (infoBtn) {
      infoBtn.classList.toggle("is-active", viewName === "info");
    }

    if (viewName === "dashboard") {
      loadDashboard();
    } else if (viewName === "study") {
      if (opts.mode) {
        state.studyMode = opts.mode;
      }
      if ("category" in opts) {
        state.studyCategory = opts.category;
      }
      if (opts.reload !== false) {
        loadNextQuestion();
      }
    } else if (viewName === "failed") {
      if (opts.scope) {
        state.failedScope = opts.scope;
      }
      loadFailedList();
    } else if (viewName === "saved") {
      loadSavedList();
    } else if (viewName === "exam") {
      renderExamView();
    } else if (viewName === "settings") {
      loadSettings();
      const fb = $("settings-reset-feedback");
      if (fb) fb.classList.add("is-hidden");
    }
  }

  function updateNavBadges(failedCount, savedCount) {
    if (typeof failedCount === "number") {
      const failedBadge = $("nav-failed-badge");
      failedBadge.textContent = String(failedCount);
      failedBadge.classList.toggle("is-hidden", failedCount <= 0);
    }
    if (typeof savedCount === "number") {
      const savedBadge = $("nav-saved-badge");
      savedBadge.textContent = String(savedCount);
      savedBadge.classList.toggle("is-hidden", savedCount <= 0);
    }
  }

  // ==================== DASHBOARD ====================
  async function loadDashboard() {
    try {
      const data = await apiFetch("/api/dashboard");
      renderDashboard(data);
    } catch (err) {
      console.error("Failed to load dashboard:", err);
    }
  }

  function renderDashboard(data) {
    const o = data.overall;
    const imgs = data.images_status;

    updateNavBadges(o.failed_active_count, o.bookmarked_count);

    // Readiness ring
    const pct = o.readiness_pct;
    const offset = RING_CIRCUMFERENCE * (1 - pct / 100);
    $("hero-ring-fill").style.strokeDashoffset = String(offset);
    $("hero-readiness-pct").textContent = `${Math.round(pct)}%`;

    // Hero copy & buttons
    const lang = state.settings.ui_language;
    const target = o.mastery_target || state.settings.mastery_target || 2;
    const masteryPhrase = formatMasteryPhrase(target);
    const remaining = o.total_questions - o.mastered_count;
    if (o.is_exam_ready) {
      $("hero-eyebrow").textContent = tr("hero_eyebrow_mastered");
      $("hero-title").textContent = tr("hero_title_ready");
      $("hero-subtitle").innerHTML =
        lang === "de"
          ? `Du hast jede einzelne Frage <strong>${masteryPhrase}</strong> richtig beantwortet. Nutze den Lernmodus jederzeit zur Wiederholung.`
          : `You answered every single question correctly <strong>${masteryPhrase}</strong>. Use Smart Study anytime for bonus review.`;
      $("btn-start-smart").textContent = tr("btn_bonus_review");
    } else if (o.total_attempts === 0) {
      $("hero-eyebrow").textContent = tr("hero_eyebrow_default");
      $("hero-title").textContent = tr("hero_title_start");
      $("hero-subtitle").innerHTML =
        lang === "de"
          ? `Beantworte jede der 197 Fragen <strong>${masteryPhrase}</strong> richtig, um 100 % Prüfungsreife zu erreichen.`
          : `Answer each of the 197 questions correctly <strong>${masteryPhrase}</strong> to reach 100% exam readiness.`;
      $("btn-start-smart").textContent = tr("btn_start_smart");
    } else {
      $("hero-eyebrow").textContent = tr("hero_eyebrow_default");
      $("hero-title").textContent = tr("hero_title_progress", {
        mastered: o.mastered_count,
        total: o.total_questions,
      });
      $("hero-subtitle").innerHTML =
        lang === "de"
          ? `Noch <strong>${remaining} Fragen</strong> ${masteryPhrase} richtig zu beantworten${
              o.failed_active_count > 0
                ? ` — inklusive <strong>${o.failed_active_count} Fehlerfragen</strong> zur Wiederholung.`
                : "."
            }`
          : `<strong>${pluralize(remaining, "question")}</strong> left to answer correctly ${masteryPhrase}${
              o.failed_active_count > 0
                ? ` — including <strong>${pluralize(o.failed_active_count, "failed question")}</strong> queued for retry.`
                : "."
            }`;
      $("btn-start-smart").textContent = tr("btn_continue_smart");
    }

    const failedHeroBtn = $("btn-start-failed-hero");
    $("hero-failed-count").textContent = String(o.failed_active_count);
    failedHeroBtn.classList.toggle("is-hidden", o.failed_active_count === 0);

    const savedHeroBtn = $("btn-open-saved-hero");
    $("hero-saved-count").textContent = String(o.bookmarked_count);
    savedHeroBtn.classList.toggle("is-hidden", o.bookmarked_count === 0);

    // KPIs
    if ($("kpi-mastered-label")) $("kpi-mastered-label").textContent = tr("kpi_mastered_label", { target });
    if ($("kpi-mastered-meta")) {
      $("kpi-mastered-meta").textContent =
        target === 1 ? tr("kpi_mastered_meta_1") : tr("kpi_mastered_meta_n", { target });
    }
    if ($("kpi-in-progress-label")) {
      $("kpi-in-progress-label").textContent =
        target === 2 ? tr("kpi_progress_label_2") : tr("kpi_progress_label_n", { target });
    }
    if ($("kpi-in-progress-meta")) {
      $("kpi-in-progress-meta").textContent =
        target === 1 ? tr("kpi_progress_meta_1") : tr("kpi_progress_meta_n", { target });
    }
    if ($("leg-progress-label")) {
      $("leg-progress-label").textContent = target === 2 ? tr("leg_progress_2") : tr("leg_progress");
    }
    $("kpi-mastered").textContent = `${o.mastered_count} / ${o.total_questions}`;
    $("kpi-in-progress").textContent = String(o.in_progress_count);
    $("kpi-failed").textContent = String(o.failed_active_count);
    $("kpi-failed-meta").textContent = tr("kpi_failed_meta", { count: o.previously_missed_count });
    $("kpi-accuracy").textContent = o.total_attempts > 0 ? `${o.accuracy_pct}%` : "—";
    $("kpi-attempts").textContent = tr("kpi_attempts", { count: o.total_attempts });

    // Stacked distribution bar
    const total = Math.max(o.total_questions, 1);
    $("seg-mastered").style.width = `${(o.mastered_count / total) * 100}%`;
    $("seg-progress").style.width = `${(o.in_progress_count / total) * 100}%`;
    $("seg-failed").style.width = `${(o.failed_active_count / total) * 100}%`;
    $("seg-unseen").style.width = `${(o.unseen_count / total) * 100}%`;
    $("dist-summary").textContent = tr("dist_summary", {
      mastered: o.mastered_count,
      total: o.total_questions,
    });
    $("leg-mastered").textContent = String(o.mastered_count);
    $("leg-progress").textContent = String(o.in_progress_count);
    $("leg-failed").textContent = String(o.failed_active_count);
    $("leg-unseen").textContent = String(o.unseen_count);

    // Pictures banner & footer status
    const missingBanner = $("missing-images-banner");
    if (!imgs.all_present) {
      missingBanner.classList.remove("is-hidden");
      $("missing-images-text").textContent =
        `${imgs.available} of ${imgs.expected} dog-expression illustrations available (missing Q${imgs.missing_ids.join(", Q")}).`;
    } else {
      missingBanner.classList.add("is-hidden");
    }
    $("footer-images-status").textContent = `${imgs.available}/${imgs.expected} dog illustrations ready`;

    // 20-category clickable grid
    const grid = $("category-grid");
    grid.innerHTML = data.categories
      .map((c) => {
        const mPct = (c.mastered / c.total) * 100;
        const pPct = (c.in_progress / c.total) * 100;
        const fPct = (c.failed_active / c.total) * 100;
        const cName = catLabel(c.category_num, c.category_name);
        const failedPill =
          c.failed_active > 0
            ? `<span class="cat-failed-tag">${c.failed_active} ${state.settings.ui_language === "de" ? "falsch" : "failed"}</span>`
            : "";
        return `
          <button class="cat-item cat-item-clickable" type="button" data-cat-num="${c.category_num}" title="${escapeHtml(cName)}">
            <div class="cat-top">
              <span class="cat-name">${c.category_num}. ${escapeHtml(cName)}</span>
              <span class="cat-counts">
                ${failedPill}
                <span>${c.mastered}/${c.total} →</span>
              </span>
            </div>
            <div class="cat-bar">
              <div class="seg seg-mastered" style="width:${mPct}%"></div>
              <div class="seg seg-progress" style="width:${pPct}%"></div>
              <div class="seg seg-failed" style="width:${fPct}%"></div>
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll(".cat-item-clickable").forEach((btn) => {
      btn.addEventListener("click", () => {
        const catNum = Number(btn.dataset.catNum);
        switchView("study", { mode: "category", category: catNum });
      });
    });
  }

  // ==================== QUICK SEARCH (EN / DE / #ID) ====================
  let searchDebounceId = null;

  async function runDashboardSearch(rawQuery) {
    const q = rawQuery.trim();
    const clearBtn = $("btn-search-clear");
    const metaEl = $("search-results-meta");
    const listEl = $("search-results-list");

    clearBtn.classList.toggle("is-hidden", q.length === 0);
    if (!q) {
      metaEl.classList.add("is-hidden");
      listEl.innerHTML = "";
      return;
    }

    try {
      const data = await apiFetch(`/api/questions/search?q=${encodeURIComponent(q)}`);
      metaEl.classList.remove("is-hidden");
      metaEl.textContent =
        data.count === 0
          ? tr("search_no_matches", { query: data.query })
          : tr("search_matches", { count: data.count });

      listEl.innerHTML = data.items
        .map((item) => buildReviewCardHtml(item, "search"))
        .join("");
      wireReviewCardActions(listEl, (btn, res) => {
        btn.classList.toggle("is-bookmarked", res.is_bookmarked);
        btn.setAttribute("aria-pressed", String(res.is_bookmarked));
        btn.querySelector("span").textContent = res.is_bookmarked ? tr("btn_saved_state") : tr("btn_save");
      });
    } catch (err) {
      console.error("Search failed:", err);
    }
  }

  // ==================== STUDY QUIZ ====================
  async function loadNextQuestion() {
    if (state.loadingNext) return;
    state.loadingNext = true;
    state.submitted = false;
    state.submitting = false;
    state.selectedOptions.clear();
    $("q-feedback").classList.add("is-hidden");
    $("btn-check-answer").classList.remove("is-hidden");
    $("btn-check-answer").disabled = true;
    $("btn-next-question").classList.add("is-hidden");

    const excludeParam = state.recentIds.slice(-4).join(",");
    const catParam =
      state.studyMode === "category" && state.studyCategory
        ? `&category=${encodeURIComponent(state.studyCategory)}`
        : "";
    const url = `/api/study/next?mode=${encodeURIComponent(state.studyMode)}&exclude=${encodeURIComponent(excludeParam)}${catParam}`;

    try {
      const data = await apiFetch(url);
      renderStudyState(data);
    } catch (err) {
      console.error("Failed to fetch next question:", err);
    } finally {
      state.loadingNext = false;
    }
  }

  function renderStudyState(data) {
    const modePill = $("study-mode-pill");
    const switchBtn = $("btn-switch-mode");
    const bonusBanner = $("bonus-review-banner");
    const emptyCard = $("study-empty-state");
    const qCard = $("question-card");

    const isDe = state.settings.ui_language === "de";
    updateNavBadges(data.failed_remaining, data.bookmarked_remaining);

    modePill.classList.remove("is-failed-mode", "is-saved-mode", "is-category-mode");

    if (state.studyMode === "category") {
      modePill.textContent = `${isDe ? "Thema" : "Topic"} ${data.category_num} · ${catLabel(data.category_num, data.category_name)}`;
      modePill.classList.add("is-category-mode");
      switchBtn.textContent = tr("mode_smart");
      switchBtn.classList.remove("is-hidden");
      $("study-remaining-text").textContent = data.all_mastered
        ? tr("study_cat_mastered")
        : tr("study_remaining_cat", { count: data.pool_remaining });
    } else if (state.studyMode === "failed") {
      modePill.textContent = tr("mode_failed");
      modePill.classList.add("is-failed-mode");
      switchBtn.textContent = tr("mode_smart");
      switchBtn.classList.remove("is-hidden");
      $("study-remaining-text").textContent =
        data.failed_remaining > 0
          ? tr("study_remaining_failed", { count: data.failed_remaining })
          : tr("study_empty_failed_title");
    } else if (state.studyMode === "bookmarked") {
      modePill.textContent = tr("mode_saved");
      modePill.classList.add("is-saved-mode");
      switchBtn.textContent = tr("mode_smart");
      switchBtn.classList.remove("is-hidden");
      $("study-remaining-text").textContent =
        data.bookmarked_remaining > 0
          ? tr("study_remaining_saved", { count: data.bookmarked_remaining })
          : tr("study_empty_saved_title");
    } else {
      modePill.textContent = data.all_mastered ? `${tr("mode_smart")} · Bonus` : tr("mode_smart");
      if (data.failed_remaining > 0) {
        switchBtn.textContent = tr("study_switch_to_failed", { count: data.failed_remaining });
        switchBtn.classList.remove("is-hidden");
      } else {
        switchBtn.classList.add("is-hidden");
      }
      $("study-remaining-text").textContent = data.all_mastered
        ? tr("study_bonus_mode")
        : `${tr("study_remaining_unmastered", { count: data.pool_remaining })}${
            data.failed_remaining > 0 ? ` · ${data.failed_remaining} ${isDe ? "Fehler" : "failed"}` : ""
          }`;
    }

    bonusBanner.classList.toggle("is-hidden", !(state.studyMode === "smart" && data.all_mastered));

    if (!data.question) {
      state.currentQuestion = null;
      state.currentProgress = null;
      qCard.classList.add("is-hidden");
      emptyCard.classList.remove("is-hidden");
      if (state.studyMode === "bookmarked") {
        $("study-empty-title").textContent = tr("study_empty_saved_title");
        $("study-empty-text").textContent = tr("study_empty_saved_text");
      } else {
        $("study-empty-title").textContent = tr("study_empty_failed_title");
        $("study-empty-text").textContent = isDe
          ? `Du hast jede zuvor falsch beantwortete Frage ${formatMasteryPhrase(state.settings.mastery_target)} richtig beantwortet.`
          : `You answered every previously failed question correctly ${formatMasteryPhrase(state.settings.mastery_target)}.`;
      }
      return;
    }

    emptyCard.classList.add("is-hidden");
    qCard.classList.remove("is-hidden");

    state.currentQuestion = data.question;
    state.currentProgress = data.progress;

    renderQuestionCard(data.question, data.progress);
  }

  function renderBookmarkButton(isBookmarked) {
    const btn = $("btn-bookmark-question");
    const label = $("btn-bookmark-label");
    btn.classList.toggle("is-bookmarked", Boolean(isBookmarked));
    btn.setAttribute("aria-pressed", String(Boolean(isBookmarked)));
    label.textContent = isBookmarked ? tr("btn_saved_state") : tr("btn_save");
  }

  function renderStreakDots(progress) {
    const target = progress.mastery_target || 2;
    const filled = Math.min(progress.consecutive_correct, target);
    const container = $("q-streak-dots");
    let html = "";
    for (let i = 0; i < target; i++) {
      html += `<span class="streak-dot ${i < filled ? "is-filled" : ""}"></span>`;
    }
    html += `<span class="streak-label">${filled} / ${target}</span>`;
    container.innerHTML = html;
  }

  function renderHistoryBanner(progress) {
    const banner = $("q-history-banner");
    banner.className = "history-banner";

    const target = progress.mastery_target || state.settings.mastery_target || 2;
    if (progress.total_wrong > 0 && progress.needs_remediation) {
      banner.classList.add("is-failed");
      const needed = Math.max(target - progress.consecutive_correct, 1);
      banner.innerHTML =
        `<span>⚠</span><span>You got this question wrong <strong>${pluralize(progress.total_wrong, "time")}</strong> before · Streak: <strong>${progress.consecutive_correct}/${target}</strong> (${needed} more right in a row to clear).</span>`;
    } else if (progress.total_wrong > 0 && progress.is_mastered) {
      banner.classList.add("is-warn-mastered");
      banner.innerHTML =
        `<span>★</span><span>Mastered (${target}/${target}) · Previously missed <strong>${pluralize(progress.total_wrong, "time")}</strong>.</span>`;
    } else if (progress.consecutive_correct > 0 && !progress.is_mastered) {
      banner.classList.add("is-progress");
      const needed = Math.max(target - progress.consecutive_correct, 1);
      banner.innerHTML =
        `<span>✓</span><span>Current streak: <strong>${progress.consecutive_correct}/${target}</strong> — get it right ${pluralize(needed, "more time")} in a row to master!</span>`;
    } else if (progress.is_mastered) {
      banner.classList.add("is-mastered");
      banner.innerHTML = `<span>✓</span><span>Mastered (${target}/${target}) · Bonus review.</span>`;
    } else {
      banner.classList.add("is-hidden");
    }
  }

  function renderQuestionCard(q, progress, preserveOrder = false) {
    const parts = qLangParts(q);
    $("q-category-chip").textContent = `${q.category_num}. ${catLabel(q.category_num, q.category_name)}`;
    $("q-id-chip").textContent =
      state.settings.ui_language === "de" ? `Frage #${q.id}` : `Question #${q.id}`;
    $("q-text").textContent = parts.primaryText;

    const qDeEl = $("q-text-de");
    if (parts.secondaryText) {
      qDeEl.textContent = parts.secondaryText;
      qDeEl.classList.remove("is-hidden");
    } else {
      qDeEl.textContent = "";
      qDeEl.classList.add("is-hidden");
    }

    renderBookmarkButton(progress.is_bookmarked);
    renderStreakDots(progress);
    renderHistoryBanner(progress);

    // Optional illustration
    const imgWrap = $("q-image-wrap");
    const imgEl = $("q-image");
    const imgMissing = $("q-image-missing");
    if (q.image_filename) {
      imgWrap.classList.remove("is-hidden");
      if (q.image_available) {
        imgEl.src = `${q.image_url}?v=${state.imageCacheBust}`;
        imgEl.classList.remove("is-hidden");
        imgMissing.classList.add("is-hidden");
      } else {
        imgEl.classList.add("is-hidden");
        imgMissing.classList.remove("is-hidden");
      }
    } else {
      imgWrap.classList.add("is-hidden");
      imgEl.removeAttribute("src");
    }

    // Bilingual options (canonical keys preserved in data-letter; visual order optionally shuffled)
    const optionsEl = $("q-options");
    const letters =
      preserveOrder && state.currentOptionOrder.length > 0
        ? state.currentOptionOrder
        : getOptionOrder(q.options);
    state.currentOptionOrder = letters;
    optionsEl.innerHTML = letters
      .map((canonicalLetter, idx) => {
        const displayLetter = DISPLAY_LETTERS[idx] || canonicalLetter;
        const isSel = state.selectedOptions.has(canonicalLetter);
        const secText = parts.secondaryOpts[canonicalLetter];
        const deLine = secText ? `<span class="opt-de">${escapeHtml(secText)}</span>` : "";
        return `
          <button class="option-btn ${isSel ? "is-selected" : ""}" type="button" data-letter="${canonicalLetter}" data-display-letter="${displayLetter}" aria-pressed="${isSel}">
            <span class="opt-check" aria-hidden="true">✓</span>
            <span class="opt-letter">${displayLetter}.</span>
            <span class="opt-body">
              <span class="opt-en">${escapeHtml(parts.primaryOpts[canonicalLetter])}</span>
              ${deLine}
            </span>
          </button>
        `;
      })
      .join("");

    optionsEl.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleOption(btn.dataset.letter));
    });

    $("kbd-hint").textContent =
      letters.length === 2
        ? "Keys: A–B or 1–2 · S to save · Enter to submit"
        : "Keys: A–D or 1–4 · S to save · Enter to submit";
  }

  async function toggleCurrentBookmark() {
    if (!state.currentQuestion) return;
    const btn = $("btn-bookmark-question");
    btn.disabled = true;
    try {
      const res = await apiFetch(`/api/bookmarks/${state.currentQuestion.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (state.currentProgress) {
        state.currentProgress.is_bookmarked = res.is_bookmarked;
        state.currentProgress.bookmarked_at = res.bookmarked_at;
      }
      renderBookmarkButton(res.is_bookmarked);
      updateNavBadges(undefined, res.bookmarked_count);
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  function toggleOption(letter) {
    if (state.submitted || state.submitting || !state.currentQuestion) return;
    if (!(letter in state.currentQuestion.options)) return;

    if (state.selectedOptions.has(letter)) {
      state.selectedOptions.delete(letter);
    } else {
      state.selectedOptions.add(letter);
    }

    const btn = document.querySelector(`#q-options .option-btn[data-letter="${letter}"]`);
    if (btn) {
      const isSelected = state.selectedOptions.has(letter);
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    }

    $("btn-check-answer").disabled = state.selectedOptions.size === 0;
  }

  async function submitCurrentAnswer() {
    if (state.submitted || state.submitting || !state.currentQuestion || state.selectedOptions.size === 0) {
      return;
    }

    state.submitting = true;
    const btnCheck = $("btn-check-answer");
    btnCheck.disabled = true;

    try {
      const result = await apiFetch("/api/study/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_id: state.currentQuestion.id,
          selected: Array.from(state.selectedOptions).sort(),
        }),
      });

      state.submitted = true;
      state.currentProgress = result.progress;
      state.recentIds.push(state.currentQuestion.id);
      if (state.recentIds.length > 8) {
        state.recentIds.shift();
      }

      renderAnswerFeedback(result);
    } catch (err) {
      btnCheck.disabled = false;
      alert(err.message);
    } finally {
      state.submitting = false;
    }
  }

  function renderAnswerFeedback(result) {
    const correctSet = new Set(result.correct_answers);
    const selectedSet = new Set(result.selected);

    document.querySelectorAll("#q-options .option-btn").forEach((btn) => {
      const letter = btn.dataset.letter;
      btn.disabled = true;
      btn.classList.remove("is-selected");

      const isCorrectOpt = correctSet.has(letter);
      const isSelectedOpt = selectedSet.has(letter);
      let tagText = "";

      if (isCorrectOpt && isSelectedOpt) {
        btn.classList.add("state-correct-selected");
        tagText = "✓ Correct";
      } else if (isCorrectOpt && !isSelectedOpt) {
        btn.classList.add("state-correct-missed");
        tagText = "✓ Correct (missed)";
      } else if (!isCorrectOpt && isSelectedOpt) {
        btn.classList.add("state-wrong-selected");
        tagText = "✕ Wrong choice";
      } else {
        btn.classList.add("state-neutral");
      }

      if (tagText) {
        const tag = document.createElement("span");
        tag.className = "opt-status-tag";
        tag.textContent = tagText;
        btn.appendChild(tag);
      }
    });

    renderBookmarkButton(result.progress.is_bookmarked);
    renderStreakDots(result.progress);
    renderHistoryBanner(result.progress);

    const fb = $("q-feedback");
    fb.className = `feedback-box ${result.is_correct ? "is-correct" : "is-wrong"}`;

    const target = result.progress.mastery_target || state.settings.mastery_target || 2;
    const streak = result.progress.consecutive_correct;
    const needed = Math.max(target - streak, 1);
    const masteryPhrase = formatMasteryPhrase(target);

    if (result.is_correct) {
      let title = "✓ Correct!";
      let detail = "";
      if (result.cleared_from_failed) {
        title = `✓ Correct — Cleared from Failed Questions & Mastered (${target}/${target})!`;
        detail = `Great recovery! You nailed this previously missed question ${masteryPhrase}.`;
      } else if (result.newly_mastered) {
        title = `✓ Correct — Question Mastered (${target}/${target})!`;
        detail = `You have answered this question correctly ${masteryPhrase}.`;
      } else if (result.progress.needs_remediation) {
        detail = `Streak is now ${streak}/${target} — answer it correctly ${pluralize(needed, "more time")} in a row to clear it from Failed Questions.`;
      } else if (result.progress.is_mastered) {
        detail = `Bonus review correct — still mastered (${target}/${target}).`;
      } else {
        detail = `Streak is now ${streak}/${target} — get it right ${pluralize(needed, "more time")} in a row to master this question.`;
      }
      fb.innerHTML = `<div class="feedback-title">${title}</div><div class="feedback-detail">${detail}</div>`;
    } else {
      const displayCorrect = mapCanonicalToDisplayLetters(
        result.correct_answers,
        state.currentOptionOrder
      );
      const answerStr = displayCorrect.join(", ");
      const missStr = pluralize(result.progress.total_wrong, "time");
      fb.innerHTML = `
        <div class="feedback-title">✕ Not quite — Streak reset to 0/${target}</div>
        <div class="feedback-detail">
          <strong>Correct answer${displayCorrect.length > 1 ? "s" : ""}: ${escapeHtml(answerStr)}</strong><br/>
          You have missed this question <strong>${missStr}</strong>. It is queued to reappear during study until you answer it correctly ${masteryPhrase}.
        </div>
      `;
    }

    $("btn-check-answer").classList.add("is-hidden");
    const nextBtn = $("btn-next-question");
    nextBtn.classList.remove("is-hidden");
    nextBtn.focus();

    $("kbd-hint").textContent = "Press S to save · Enter for Next Question";
  }

  // ==================== SHARED REVIEW CARD BUILDER (FAILED & SAVED) ====================
  function buildReviewCardHtml(item, prefix) {
    const { question: q, progress: p } = item;
    const parts = qLangParts(q);
    const isDe = state.settings.ui_language === "de";
    const missBadge =
      p.total_wrong > 0
        ? `<span class="badge-miss">${isDe ? "Falsch" : "Missed"} ${p.total_wrong}×</span>`
        : "";
    const streakBadge = p.is_mastered
      ? `<span class="badge-streak is-mastered">✓ ${isDe ? "Gemeistert" : "Mastered"} (${p.mastery_target}/${p.mastery_target})</span>`
      : `<span class="badge-streak">${isDe ? "Serie" : "Streak"} ${p.consecutive_correct}/${p.mastery_target}</span>`;

    const imgHtml =
      q.image_filename && q.image_available
        ? `<img class="failed-thumb" src="${q.image_url}?v=${state.imageCacheBust}" alt="Question ${q.id} illustration" />`
        : "";

    const qSecHtml = parts.secondaryText
      ? `<p class="failed-q-text-de">${escapeHtml(parts.secondaryText)}</p>`
      : "";

    const correctSet = new Set(q.correct_answers);
    const optsHtml = Object.keys(q.options)
      .sort()
      .map((letter) => {
        const isRight = correctSet.has(letter);
        const secLine = parts.secondaryOpts[letter]
          ? `<span class="review-opt-de">${escapeHtml(parts.secondaryOpts[letter])}</span>`
          : "";
        return `
          <div class="review-opt ${isRight ? "is-correct" : ""}">
            <span>${isRight ? "✓" : "•"}</span>
            <span class="review-opt-text">
              <span><strong>${letter}.</strong> ${escapeHtml(parts.primaryOpts[letter])}</span>
              ${secLine}
            </span>
          </div>
        `;
      })
      .join("");

    const savedClass = p.is_bookmarked ? "is-bookmarked" : "";
    const savedLabel = p.is_bookmarked ? tr("btn_saved_state") : tr("btn_save");

    return `
      <article class="failed-card" data-card-qid="${q.id}">
        <div class="failed-card-top">
          <div class="q-meta-left">
            <span class="q-cat-chip">${q.category_num}. ${escapeHtml(catLabel(q.category_num, q.category_name))}</span>
            <span class="q-id-chip">${isDe ? "Frage" : "Question"} #${q.id}</span>
          </div>
          <div class="failed-badges">
            ${missBadge}
            ${streakBadge}
            <button class="bookmark-btn btn-card-bookmark ${savedClass}" type="button"
                    data-qid="${q.id}" aria-pressed="${Boolean(p.is_bookmarked)}">
              ${bookmarkSvg()}
              <span>${savedLabel}</span>
            </button>
          </div>
        </div>
        <p class="failed-q-text">${escapeHtml(parts.primaryText)}</p>
        ${qSecHtml}
        <button class="btn btn-secondary btn-sm btn-toggle-drawer" type="button" data-drawer="${prefix}-drawer-${q.id}">
          ${isDe ? "Richtige Antwort(en) zeigen" : `Show Correct Answer${q.correct_answers.length > 1 ? "s" : ""}`} (${q.correct_answers.join(", ")})
        </button>
        <div class="failed-answers-drawer is-hidden" id="${prefix}-drawer-${q.id}">
          ${imgHtml}
          ${optsHtml}
        </div>
      </article>
    `;
  }

  function wireReviewCardActions(container, onBookmarkChanged) {
    container.querySelectorAll(".btn-toggle-drawer").forEach((btn) => {
      btn.dataset.closedLabel = btn.textContent;
      btn.addEventListener("click", () => {
        const drawer = $(btn.dataset.drawer);
        const willOpen = drawer.classList.contains("is-hidden");
        drawer.classList.toggle("is-hidden", !willOpen);
        btn.textContent = willOpen ? tr("btn_hide_answers") : btn.dataset.closedLabel;
      });
    });

    container.querySelectorAll(".btn-card-bookmark").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const qid = Number(btn.dataset.qid);
        btn.disabled = true;
        try {
          const res = await apiFetch(`/api/bookmarks/${qid}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          updateNavBadges(undefined, res.bookmarked_count);
          onBookmarkChanged(btn, res);
        } catch (err) {
          alert(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  // ==================== FAILED QUESTIONS VIEW ====================
  async function loadFailedList() {
    document.querySelectorAll(".filter-pill[data-scope]").forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.scope === state.failedScope);
    });

    try {
      const data = await apiFetch(`/api/failed?scope=${encodeURIComponent(state.failedScope)}`);
      renderFailedList(data);
    } catch (err) {
      console.error("Failed to load failed questions:", err);
    }
  }

  function renderFailedList(data) {
    updateNavBadges(data.active_count, undefined);
    $("count-scope-active").textContent = String(data.active_count);
    $("count-scope-all").textContent = String(data.all_count);

    const drillBtn = $("btn-drill-failed");
    $("btn-drill-failed-count").textContent = String(data.active_count);
    drillBtn.classList.toggle("is-hidden", data.active_count === 0);

    const emptyEl = $("failed-empty");
    const listEl = $("failed-list");

    if (data.items.length === 0) {
      listEl.innerHTML = "";
      emptyEl.classList.remove("is-hidden");
      if (state.failedScope === "active" && data.all_count > 0) {
        $("failed-empty-title").textContent = "All failed questions are cleared!";
        $("failed-empty-desc").textContent =
          `You have cleared every question you previously missed (${state.settings.mastery_target}/${state.settings.mastery_target}). Switch to "All Previously Missed" (${data.all_count}) to review your history.`;
      } else {
        $("failed-empty-title").textContent = "No failed questions yet!";
        $("failed-empty-desc").textContent =
          `Any question you miss during Smart Study will appear here with its miss count until you get it right ${formatMasteryPhrase(state.settings.mastery_target)}.`;
      }
      return;
    }

    emptyEl.classList.add("is-hidden");
    listEl.innerHTML = data.items.map((item) => buildReviewCardHtml(item, "failed")).join("");
    wireReviewCardActions(listEl, (btn, res) => {
      btn.classList.toggle("is-bookmarked", res.is_bookmarked);
      btn.setAttribute("aria-pressed", String(res.is_bookmarked));
      btn.querySelector("span").textContent = res.is_bookmarked ? "Saved" : "Save";
    });
  }

  // ==================== SAVED / BOOKMARKED QUESTIONS VIEW ====================
  async function loadSavedList() {
    try {
      const data = await apiFetch("/api/bookmarks");
      renderSavedList(data);
    } catch (err) {
      console.error("Failed to load saved questions:", err);
    }
  }

  function renderSavedList(data) {
    updateNavBadges(undefined, data.count);

    const drillBtn = $("btn-drill-saved");
    $("btn-drill-saved-count").textContent = String(data.count);
    drillBtn.classList.toggle("is-hidden", data.count === 0);

    const emptyEl = $("saved-empty");
    const listEl = $("saved-list");

    if (data.items.length === 0) {
      listEl.innerHTML = "";
      emptyEl.classList.remove("is-hidden");
      return;
    }

    emptyEl.classList.add("is-hidden");
    listEl.innerHTML = data.items.map((item) => buildReviewCardHtml(item, "saved")).join("");
    wireReviewCardActions(listEl, (_btn, res) => {
      if (!res.is_bookmarked) {
        loadSavedList();
      }
    });
  }

  // ==================== MOCK EXAM (30 Q · 20 MIN) ====================
  function formatTimeMMSS(totalSeconds) {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function stopExamTimer() {
    if (examState.timerId !== null) {
      clearInterval(examState.timerId);
      examState.timerId = null;
    }
  }

  function showExamOverview() {
    examState.results = null;
    renderExamView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderExamView() {
    const showIntro = !examState.active && !examState.results;
    $("exam-intro").classList.toggle("is-hidden", !showIntro);
    $("exam-active").classList.toggle("is-hidden", !examState.active);
    $("exam-results").classList.toggle("is-hidden", examState.active || !examState.results);
    if (showIntro) {
      loadExamHistory();
    } else {
      $("exam-history-card").classList.add("is-hidden");
    }
  }

  async function loadExamHistory() {
    try {
      const data = await apiFetch("/api/exam/history");
      const card = $("exam-history-card");
      if (!data.items || data.items.length === 0) {
        card.classList.add("is-hidden");
        return;
      }
      card.classList.remove("is-hidden");
      $("exam-history-summary").textContent = tr("exam_history_summary", {
        total: data.total_exams,
        passed: data.passed_count,
        best: data.best_score_pct,
      });
      const listEl = $("exam-history-list");
      listEl.innerHTML = data.items
        .map((h) => {
          const badge = h.passed
            ? `<span class="badge-pass">${tr("exam_passed")}</span>`
            : `<span class="badge-miss">${tr("exam_not_passed")}</span>`;
          const dt = h.completed_at ? new Date(h.completed_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
          const timeStr = h.timed_out
            ? `${formatTimeMMSS(h.elapsed_seconds)} (${state.settings.ui_language === "de" ? "Zeit abgelaufen" : "timeout"})`
            : formatTimeMMSS(h.elapsed_seconds);
          const inner = `
              <div class="exam-history-left">
                ${badge}
                <span class="exam-history-score">${h.correct_count} / ${h.total_questions} (${h.score_pct}%)</span>
              </div>
              <div class="exam-history-right">
                <span class="exam-history-meta">${timeStr} · ${escapeHtml(dt)}</span>
                ${h.has_details ? `<span class="exam-history-arrow" aria-hidden="true">→</span>` : ""}
              </div>
          `;
          if (h.has_details) {
            return `<button type="button" class="exam-history-row exam-history-row-clickable" data-exam-id="${h.id}" title="${escapeHtml(tr("exam_history_open_review"))}">${inner}</button>`;
          }
          return `<div class="exam-history-row">${inner}</div>`;
        })
        .join("");

      listEl.querySelectorAll(".exam-history-row-clickable").forEach((btn) => {
        btn.addEventListener("click", () => {
          openExamHistoryDetail(Number(btn.dataset.examId));
        });
      });
    } catch (err) {
      console.error("Failed to load exam history:", err);
    }
  }

  async function openExamHistoryDetail(examId) {
    try {
      const detail = await apiFetch(`/api/exam/history/${examId}`);
      examState.active = false;
      examState.optionOrders = {};
      examState.reviewFilter = "all";
      examState.results = detail;
      renderExamView();
      renderExamResults();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      alert(err.message);
    }
  }

  function updateExamTimerUI() {
    const pill = $("exam-timer");
    pill.textContent = `⏱ ${formatTimeMMSS(examState.remainingSeconds)}`;
    pill.classList.remove("is-warning", "is-danger");
    if (examState.remainingSeconds <= 60) {
      pill.classList.add("is-danger");
    } else if (examState.remainingSeconds <= 180) {
      pill.classList.add("is-warning");
    }
  }

  async function startMockExam() {
    stopExamTimer();
    examState.grading = false;
    examState.results = null;
    try {
      const data = await apiFetch("/api/exam/start");
      examState.questions = data.questions || [];
      examState.optionOrders = {};
      for (const q of examState.questions) {
        examState.optionOrders[q.id] = getOptionOrder(q.options);
      }
      examState.answers = {};
      examState.index = 0;
      examState.durationSeconds = data.duration_seconds || 1200;
      examState.remainingSeconds = examState.durationSeconds;
      examState.active = true;
      examState.reviewFilter = "all";

      renderExamView();
      updateExamTimerUI();
      renderExamQuestion();

      examState.timerId = setInterval(() => {
        examState.remainingSeconds -= 1;
        updateExamTimerUI();
        if (examState.remainingSeconds <= 0) {
          stopExamTimer();
          finishMockExam(true);
        }
      }, 1000);
    } catch (err) {
      alert(err.message);
    }
  }

  function countExamAnswered() {
    let n = 0;
    for (const q of examState.questions) {
      const set = examState.answers[q.id];
      if (set && set.size > 0) n += 1;
    }
    return n;
  }

  function renderExamNavStrip() {
    const strip = $("exam-nav-strip");
    strip.innerHTML = examState.questions
      .map((q, idx) => {
        const answered = examState.answers[q.id] && examState.answers[q.id].size > 0;
        const cls = [
          "exam-num-btn",
          answered ? "is-answered" : "",
          idx === examState.index ? "is-current" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<button class="${cls}" type="button" data-exam-idx="${idx}">${idx + 1}</button>`;
      })
      .join("");

    strip.querySelectorAll(".exam-num-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        examState.index = Number(btn.dataset.examIdx);
        renderExamQuestion();
      });
    });
  }

  function renderExamQuestion() {
    const q = examState.questions[examState.index];
    if (!q) return;

    const parts = qLangParts(q);
    const total = examState.questions.length;
    const answered = countExamAnswered();
    $("exam-progress-text").textContent =
      state.settings.ui_language === "de"
        ? `Frage ${examState.index + 1} von ${total} · ${answered} beantwortet`
        : `Question ${examState.index + 1} of ${total} · ${answered} answered`;
    $("exam-cat-chip").textContent = `${q.category_num}. ${catLabel(q.category_num, q.category_name)}`;
    $("exam-qid-chip").textContent =
      state.settings.ui_language === "de" ? `Frage #${q.id}` : `Question #${q.id}`;
    $("exam-index-chip").textContent = `${examState.index + 1} / ${total}`;
    $("exam-q-text").textContent = parts.primaryText;

    const qDeEl = $("exam-q-text-de");
    if (parts.secondaryText) {
      qDeEl.textContent = parts.secondaryText;
      qDeEl.classList.remove("is-hidden");
    } else {
      qDeEl.textContent = "";
      qDeEl.classList.add("is-hidden");
    }

    const imgWrap = $("exam-img-wrap");
    const imgEl = $("exam-img");
    if (q.image_filename && q.image_available) {
      imgWrap.classList.remove("is-hidden");
      imgEl.src = `${q.image_url}?v=${state.imageCacheBust}`;
    } else {
      imgWrap.classList.add("is-hidden");
      imgEl.removeAttribute("src");
    }

    const selectedSet = examState.answers[q.id] || new Set();
    const letters = examState.optionOrders[q.id] || Object.keys(q.options).sort();
    const optionsEl = $("exam-options");
    optionsEl.innerHTML = letters
      .map((canonicalLetter, idx) => {
        const displayLetter = DISPLAY_LETTERS[idx] || canonicalLetter;
        const isSel = selectedSet.has(canonicalLetter);
        const secText = parts.secondaryOpts[canonicalLetter];
        const deLine = secText ? `<span class="opt-de">${escapeHtml(secText)}</span>` : "";
        return `
          <button class="option-btn ${isSel ? "is-selected" : ""}" type="button" data-letter="${canonicalLetter}" data-display-letter="${displayLetter}" aria-pressed="${isSel}">
            <span class="opt-check" aria-hidden="true">✓</span>
            <span class="opt-letter">${displayLetter}.</span>
            <span class="opt-body">
              <span class="opt-en">${escapeHtml(parts.primaryOpts[canonicalLetter])}</span>
              ${deLine}
            </span>
          </button>
        `;
      })
      .join("");

    optionsEl.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleExamOption(btn.dataset.letter));
    });

    $("btn-exam-prev").disabled = examState.index === 0;
    $("btn-exam-next").textContent =
      examState.index === total - 1 ? tr("btn_exam_finish_tick") : tr("btn_exam_next");

    renderExamNavStrip();
  }

  function toggleExamOption(letter) {
    const q = examState.questions[examState.index];
    if (!q || !(letter in q.options)) return;
    if (!examState.answers[q.id]) {
      examState.answers[q.id] = new Set();
    }
    const set = examState.answers[q.id];
    if (set.has(letter)) {
      set.delete(letter);
    } else {
      set.add(letter);
    }
    renderExamQuestion();
  }

  async function finishMockExam(timedOut = false) {
    if (!examState.active || examState.grading) return;
    const unanswered = examState.questions.length - countExamAnswered();
    if (!timedOut && unanswered > 0) {
      const confirmMsg =
        unanswered === 1
          ? tr("exam_confirm_unanswered_one")
          : tr("exam_confirm_unanswered_many", { count: unanswered });
      const ok = window.confirm(confirmMsg);
      if (!ok) return;
    }

    stopExamTimer();
    examState.grading = true;
    const elapsed = examState.durationSeconds - Math.max(0, examState.remainingSeconds);

    const answersPayload = {};
    for (const q of examState.questions) {
      const set = examState.answers[q.id];
      if (set && set.size > 0) {
        answersPayload[String(q.id)] = Array.from(set).sort();
      }
    }

    try {
      const results = await apiFetch("/api/exam/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_ids: examState.questions.map((q) => q.id),
          answers: answersPayload,
          elapsed_seconds: elapsed,
          timed_out: timedOut,
        }),
      });
      results.elapsed_seconds = elapsed;
      results.timed_out = timedOut;
      examState.active = false;
      examState.results = results;
      renderExamView();
      renderExamResults();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      alert(err.message);
    } finally {
      examState.grading = false;
    }
  }

  function renderExamResults() {
    const r = examState.results;
    if (!r) return;

    const hero = $("exam-result-hero");
    hero.className = `exam-result-hero ${r.passed ? "is-passed" : "is-failed"}`;
    $("exam-result-badge").textContent = r.passed ? tr("exam_passed") : tr("exam_not_passed");
    $("exam-result-score").textContent = `${r.correct_count} / ${r.total_questions} (${r.score_pct}%)`;
    const timeNote = r.timed_out
      ? tr("exam_time_expired", { time: formatTimeMMSS(r.elapsed_seconds) })
      : tr("exam_completed_in", { time: formatTimeMMSS(r.elapsed_seconds) });
    const passNote = tr("exam_pass_mark_meta", {
      threshold: r.pass_threshold,
      total: r.total_questions,
    });
    const unansNote =
      r.unanswered_count > 0
        ? ` · ${tr("exam_unanswered_meta", { count: r.unanswered_count })}`
        : "";
    $("exam-result-meta").textContent = `${timeNote} · ${passNote}${unansNote}`;

    $("exam-filter-all-count").textContent = String(r.total_questions);
    $("exam-filter-wrong-count").textContent = String(r.wrong_count);

    document.querySelectorAll("[data-exam-filter]").forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.examFilter === examState.reviewFilter);
    });

    const items =
      examState.reviewFilter === "wrong"
        ? r.items.filter((it) => !it.is_correct)
        : r.items;

    const listEl = $("exam-review-list");
    if (items.length === 0) {
      listEl.innerHTML = `<div class="card empty-state"><div class="empty-icon">✓</div><h2>${escapeHtml(tr("exam_perfect_title"))}</h2><p>${escapeHtml(tr("exam_perfect_desc"))}</p></div>`;
      return;
    }

    listEl.innerHTML = items
      .map((item, idx) => {
        const q = item.question;
        const parts = qLangParts(q);
        const selectedSet = new Set(item.selected);
        const correctSet = new Set(q.correct_answers);
        const isDe = state.settings.ui_language === "de";
        const statusBadge = item.is_correct
          ? `<span class="badge-pass">✓ ${isDe ? "Richtig" : "Correct"}</span>`
          : item.is_unanswered
          ? `<span class="badge-miss">${isDe ? "Unbeantwortet" : "Unanswered"}</span>`
          : `<span class="badge-miss">✕ ${isDe ? "Falsch" : "Incorrect"}</span>`;
        const qDeHtml = parts.secondaryText
          ? `<p class="failed-q-text-de">${escapeHtml(parts.secondaryText)}</p>`
          : "";
        const imgHtml =
          q.image_filename && q.image_available
            ? `<img class="failed-thumb" src="${q.image_url}?v=${state.imageCacheBust}" alt="Question ${q.id} illustration" />`
            : "";

        const order = examState.optionOrders[q.id] || Object.keys(q.options).sort();
        const optsHtml = order
          .map((canonicalLetter, optIdx) => {
            const displayLetter = DISPLAY_LETTERS[optIdx] || canonicalLetter;
            const isRight = correctSet.has(canonicalLetter);
            const isPicked = selectedSet.has(canonicalLetter);
            let cls = "review-opt";
            let sym = "•";
            if (isRight && isPicked) {
              cls += " is-correct";
              sym = "✓";
            } else if (isRight && !isPicked) {
              cls += " is-missed-pick";
              sym = "✓";
            } else if (!isRight && isPicked) {
              cls += " is-wrong-pick";
              sym = "✕";
            }
            const secText = parts.secondaryOpts[canonicalLetter];
            const deLine = secText ? `<span class="review-opt-de">${escapeHtml(secText)}</span>` : "";
            return `
              <div class="${cls}">
                <span>${sym}</span>
                <span class="review-opt-text">
                  <span><strong>${displayLetter}.</strong> ${escapeHtml(parts.primaryOpts[canonicalLetter])}</span>
                  ${deLine}
                </span>
              </div>
            `;
          })
          .join("");

        const savedClass = item.is_bookmarked ? "is-bookmarked" : "";
        const savedLabel = item.is_bookmarked ? tr("btn_saved_state") : tr("btn_save");

        return `
          <article class="failed-card">
            <div class="failed-card-top">
              <div class="q-meta-left">
                <span class="q-cat-chip">${q.category_num}. ${escapeHtml(catLabel(q.category_num, q.category_name))}</span>
                <span class="q-id-chip">${isDe ? "Frage" : "Question"} #${q.id}</span>
              </div>
              <div class="failed-badges">
                ${statusBadge}
                <button class="bookmark-btn btn-exam-bookmark ${savedClass}" type="button"
                        data-qid="${q.id}" aria-pressed="${Boolean(item.is_bookmarked)}">
                  ${bookmarkSvg()}
                  <span>${savedLabel}</span>
                </button>
              </div>
            </div>
            <p class="failed-q-text">${idx + 1}. ${escapeHtml(parts.primaryText)}</p>
            ${qDeHtml}
            ${imgHtml}
            <div>${optsHtml}</div>
          </article>
        `;
      })
      .join("");

    listEl.querySelectorAll(".btn-exam-bookmark").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const qid = Number(btn.dataset.qid);
        btn.disabled = true;
        try {
          const res = await apiFetch(`/api/bookmarks/${qid}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          updateNavBadges(undefined, res.bookmarked_count);
          btn.classList.toggle("is-bookmarked", res.is_bookmarked);
          btn.setAttribute("aria-pressed", String(res.is_bookmarked));
          btn.querySelector("span").textContent = res.is_bookmarked ? tr("btn_saved_state") : tr("btn_save");
          const targetItem = examState.results.items.find((it) => it.question.id === qid);
          if (targetItem) targetItem.is_bookmarked = res.is_bookmarked;
        } catch (err) {
          alert(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  // ==================== MODALS (PDF IMPORT, RESET, LIGHTBOX) ====================
  function openModal(id) {
    $(id).classList.remove("is-hidden");
  }

  function closeModal(id) {
    $(id).classList.add("is-hidden");
  }

  async function handlePdfUpload(event) {
    event.preventDefault();
    const fileInput = $("pdf-file-input");
    const statusEl = $("pdf-upload-status");
    const submitBtn = $("btn-pdf-submit");

    if (!fileInput.files || !fileInput.files[0]) return;

    const formData = new FormData();
    formData.append("file", fileInput.files[0]);

    submitBtn.disabled = true;
    submitBtn.textContent = "Extracting…";
    statusEl.classList.add("is-hidden");

    try {
      const data = await apiFetch("/api/import-pdf", {
        method: "POST",
        body: formData,
      });
      state.imageCacheBust = Date.now();
      statusEl.className = "upload-status is-ok";
      statusEl.textContent = `Extracted ${data.extracted.length} dog illustrations successfully!`;
      fileInput.value = "";
      loadDashboard();
    } catch (err) {
      statusEl.className = "upload-status is-err";
      statusEl.textContent = err.message;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Extract 7 Pictures";
    }
  }

  async function handleResetProgress() {
    const btn = $("btn-confirm-reset");
    const clearBookmarks = Boolean($("chk-clear-bookmarks")?.checked);
    const clearExamHistory = $("chk-clear-exam-history")
      ? Boolean($("chk-clear-exam-history").checked)
      : true;
    btn.disabled = true;
    try {
      const data = await apiFetch("/api/progress/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clear_bookmarks: clearBookmarks,
          clear_exam_history: clearExamHistory,
        }),
      });
      state.recentIds = [];
      state.currentQuestion = null;
      state.currentProgress = null;
      examState.results = null;
      if ($("chk-clear-bookmarks")) $("chk-clear-bookmarks").checked = false;
      closeModal("modal-reset");
      renderDashboard(data.dashboard);
      if (state.view === "failed") loadFailedList();
      if (state.view === "saved") loadSavedList();
      const fb = $("settings-reset-feedback");
      if (fb && state.view === "settings") {
        fb.textContent = tr("reset_done");
        fb.className = "settings-feedback is-ok";
      }
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ==================== EVENT LISTENERS ====================
  function bindEvents() {
    $("brand-home").addEventListener("click", () => switchView("dashboard"));
    $("btn-theme-toggle").addEventListener("click", toggleTheme);

    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.view;
        if (target === "study") {
          switchView("study", { mode: "smart" });
        } else if (target === "exam" && state.view === "exam" && !examState.active && examState.results) {
          showExamOverview();
        } else {
          switchView(target);
        }
      });
    });

    // Settings, Info & Reset views
    $("btn-lang-toggle").addEventListener("click", toggleLanguage);
    $("btn-open-info").addEventListener("click", () => switchView("info"));
    $("btn-info-back-dash").addEventListener("click", () => switchView("settings"));
    $("btn-open-settings").addEventListener("click", () => switchView("settings"));
    $("btn-settings-back-dash").addEventListener("click", () => switchView("dashboard"));
    $("setting-ui-language").addEventListener("change", (e) => {
      setLanguage(e.target.value);
    });
    $("setting-mastery-target").addEventListener("change", (e) => {
      saveSettingPatch({ mastery_target: Number(e.target.value) });
    });
    $("setting-show-german").addEventListener("change", (e) => {
      saveSettingPatch({ show_german: Boolean(e.target.checked) });
    });
    $("setting-shuffle-options").addEventListener("change", (e) => {
      saveSettingPatch({ shuffle_options: Boolean(e.target.checked) });
    });
    $("setting-dark-theme").addEventListener("change", (e) => {
      applyTheme(e.target.checked ? "dark" : "light");
    });
    $("setting-exam-count").addEventListener("change", (e) => {
      saveSettingPatch({ exam_question_count: Number(e.target.value) });
    });
    $("setting-exam-duration").addEventListener("change", (e) => {
      saveSettingPatch({ exam_duration_minutes: Number(e.target.value) });
    });
    $("setting-exam-pass-pct").addEventListener("change", (e) => {
      saveSettingPatch({ exam_pass_pct: Number(e.target.value) });
    });
    $("btn-backup-save-file").addEventListener("click", handleSaveBackupFile);
    $("btn-backup-load-file").addEventListener("click", () => {
      const inp = $("backup-file-input");
      if (inp) {
        inp.value = "";
        inp.click();
      }
    });
    $("backup-file-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleLoadBackupFile(file);
    });
    $("btn-settings-pdf").addEventListener("click", () => openModal("modal-pdf"));
    $("btn-settings-reset").addEventListener("click", handleSettingsReset);

    // Dashboard actions
    $("btn-start-smart").addEventListener("click", () => switchView("study", { mode: "smart" }));
    $("btn-start-exam-hero").addEventListener("click", () => {
      if (!examState.active) examState.results = null;
      switchView("exam");
    });
    $("btn-start-failed-hero").addEventListener("click", () => switchView("study", { mode: "failed" }));
    $("btn-open-saved-hero").addEventListener("click", () => switchView("saved"));
    $("kpi-failed-card").addEventListener("click", () => switchView("failed", { scope: "active" }));
    $("btn-open-pdf-banner").addEventListener("click", () => openModal("modal-pdf"));
    $("btn-open-pdf-footer").addEventListener("click", () => openModal("modal-pdf"));
    $("btn-open-reset").addEventListener("click", () => openModal("modal-reset"));

    // Dashboard quick search
    $("dashboard-search-input").addEventListener("input", (e) => {
      clearTimeout(searchDebounceId);
      const val = e.target.value;
      searchDebounceId = setTimeout(() => runDashboardSearch(val), 180);
    });
    $("btn-search-clear").addEventListener("click", () => {
      $("dashboard-search-input").value = "";
      runDashboardSearch("");
      $("dashboard-search-input").focus();
    });

    // Study actions
    $("btn-bookmark-question").addEventListener("click", toggleCurrentBookmark);
    $("btn-check-answer").addEventListener("click", submitCurrentAnswer);
    $("btn-next-question").addEventListener("click", loadNextQuestion);
    $("btn-study-back-dash").addEventListener("click", () => switchView("dashboard"));
    $("btn-empty-smart").addEventListener("click", () => switchView("study", { mode: "smart" }));
    $("btn-empty-dash").addEventListener("click", () => switchView("dashboard"));
    $("btn-switch-mode").addEventListener("click", () => {
      state.studyMode = state.studyMode === "smart" ? "failed" : "smart";
      loadNextQuestion();
    });

    // Lightbox on question picture
    $("q-image").addEventListener("click", () => {
      if ($("q-image").src) {
        $("lightbox-img").src = $("q-image").src;
        openModal("modal-lightbox");
      }
    });

    // Failed & Saved view actions
    $("btn-drill-failed").addEventListener("click", () => switchView("study", { mode: "failed" }));
    $("btn-failed-to-smart").addEventListener("click", () => switchView("study", { mode: "smart" }));
    $("btn-drill-saved").addEventListener("click", () => switchView("study", { mode: "bookmarked" }));
    $("btn-saved-to-smart").addEventListener("click", () => switchView("study", { mode: "smart" }));

    document.querySelectorAll(".filter-pill[data-scope]").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.failedScope = pill.dataset.scope;
        loadFailedList();
      });
    });

    // Mock Exam actions
    $("btn-exam-begin").addEventListener("click", startMockExam);
    $("btn-exam-retry").addEventListener("click", startMockExam);
    $("btn-exam-history").addEventListener("click", showExamOverview);
    $("btn-exam-to-dash").addEventListener("click", () => {
      examState.results = null;
      switchView("dashboard");
    });
    $("btn-exam-finish").addEventListener("click", () => finishMockExam(false));
    $("btn-exam-prev").addEventListener("click", () => {
      if (examState.index > 0) {
        examState.index -= 1;
        renderExamQuestion();
      }
    });
    $("btn-exam-next").addEventListener("click", () => {
      if (examState.index < examState.questions.length - 1) {
        examState.index += 1;
        renderExamQuestion();
      } else {
        finishMockExam(false);
      }
    });
    $("exam-img").addEventListener("click", () => {
      if ($("exam-img").src) {
        $("lightbox-img").src = $("exam-img").src;
        openModal("modal-lightbox");
      }
    });
    document.querySelectorAll("[data-exam-filter]").forEach((pill) => {
      pill.addEventListener("click", () => {
        examState.reviewFilter = pill.dataset.examFilter;
        renderExamResults();
      });
    });

    // Modals
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.add("is-hidden");
      });
    });
    $("pdf-upload-form").addEventListener("submit", handlePdfUpload);
    $("btn-confirm-reset").addEventListener("click", handleResetProgress);

    // Keyboard shortcuts in Study View
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        ["modal-pdf", "modal-reset", "modal-lightbox"].forEach(closeModal);
        return;
      }
      const anyModalOpen = ["modal-pdf", "modal-reset", "modal-lightbox"].some(
        (id) => !$(id).classList.contains("is-hidden")
      );
      if (anyModalOpen) return;
      if (state.view !== "study" || !state.currentQuestion) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const activeEl = document.activeElement;
      const activeTag = activeEl?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

      const lower = e.key.toLowerCase();
      if (lower === "s") {
        e.preventDefault();
        toggleCurrentBookmark();
        return;
      }

      const keyIndexMap = {
        a: 0, "1": 0,
        b: 1, "2": 1,
        c: 2, "3": 2,
        d: 3, "4": 3,
      };
      const optIdx = keyIndexMap[lower];
      if (optIdx !== undefined && !state.submitted && !state.submitting) {
        const canonicalLetter = state.currentOptionOrder[optIdx];
        if (canonicalLetter) {
          e.preventDefault();
          toggleOption(canonicalLetter);
        }
        return;
      }
      if (e.key === "Enter") {
        // Don't hijack Enter when focused on toolbar/nav/bookmark buttons.
        if (
          activeTag === "BUTTON" &&
          !activeEl.classList.contains("option-btn") &&
          activeEl.id !== "btn-check-answer" &&
          activeEl.id !== "btn-next-question"
        ) {
          return;
        }
        if (!state.submitted && !state.submitting && state.selectedOptions.size > 0) {
          e.preventDefault();
          submitCurrentAnswer();
        } else if (state.submitted && !state.loadingNext) {
          e.preventDefault();
          loadNextQuestion();
        }
      }
    });
  }

  // ==================== SETTINGS & RESET ====================
  function formatMasteryPhrase(target) {
    if (state.settings.ui_language === "de") {
      if (target === 1) return "1×";
      if (target === 2) return "2× hintereinander";
      return `${target}× hintereinander`;
    }
    if (target === 1) return "once";
    if (target === 2) return "twice in a row";
    return `${target} times in a row`;
  }

  function refreshCurrentViewAfterLanguageChange() {
    if (state.view === "dashboard") {
      loadDashboard();
    } else if (state.view === "study" && state.currentQuestion && state.currentProgress) {
      renderQuestionCard(state.currentQuestion, state.currentProgress, true);
    } else if (state.view === "failed") {
      loadFailedList();
    } else if (state.view === "saved") {
      loadSavedList();
    } else if (state.view === "exam") {
      if (examState.active) renderExamQuestion();
      else if (examState.results) renderExamResults();
      else loadExamHistory();
    }
  }

  async function setLanguage(lang) {
    const clean = lang === "de" ? "de" : "en";
    state.settings.ui_language = clean;
    applySettingsToUI({ ui_language: clean });
    refreshCurrentViewAfterLanguageChange();
    await saveSettingPatch({ ui_language: clean });
  }

  function toggleLanguage() {
    const next = state.settings.ui_language === "de" ? "en" : "de";
    setLanguage(next);
  }

  function applySettingsToUI(settings) {
    state.settings = { ...state.settings, ...settings };
    const s = state.settings;
    const lang = s.ui_language === "en" ? "en" : "de";
    s.ui_language = lang;

    document.documentElement.dataset.hideGerman = String(!s.show_german);
    try {
      localStorage.setItem("sachkunde_lang", lang);
    } catch (_e) {}

    if (I18N) I18N.applyStaticTranslations(lang);
    if ($("lang-toggle-label")) $("lang-toggle-label").textContent = lang.toUpperCase();
    if ($("setting-ui-language")) $("setting-ui-language").value = lang;
    if ($("setting-mastery-target")) $("setting-mastery-target").value = String(s.mastery_target);
    if ($("setting-show-german")) $("setting-show-german").checked = Boolean(s.show_german);
    if ($("setting-shuffle-options")) $("setting-shuffle-options").checked = Boolean(s.shuffle_options);
    if ($("setting-dark-theme")) {
      $("setting-dark-theme").checked = document.documentElement.dataset.theme === "dark";
    }
    if ($("setting-exam-count")) $("setting-exam-count").value = String(s.exam_question_count);
    if ($("setting-exam-duration")) $("setting-exam-duration").value = String(s.exam_duration_minutes);
    const passPct = Number(s.exam_pass_pct) || 67;
    if ($("setting-exam-pass-pct")) $("setting-exam-pass-pct").value = String(passPct);

    // Update dynamic Mock Exam labels
    const heroExamBtn = $("btn-start-exam-hero");
    if (heroExamBtn) {
      heroExamBtn.textContent =
        lang === "de"
          ? `Probeprüfung (${s.exam_question_count} F · ${s.exam_duration_minutes}m)`
          : `Mock Exam (${s.exam_question_count} Q · ${s.exam_duration_minutes}m)`;
    }
    if ($("exam-rule-count")) $("exam-rule-count").textContent = String(s.exam_question_count);
    if ($("exam-rule-time")) $("exam-rule-time").textContent = `${s.exam_duration_minutes}:00`;
    const passMark = Math.max(
      1,
      Math.min(s.exam_question_count, Math.floor((s.exam_question_count * passPct) / 100 + 0.5))
    );
    if ($("exam-rule-pass")) {
      $("exam-rule-pass").textContent = `${passMark} / ${s.exam_question_count}`;
    }
    if ($("exam-rule-pass-lbl")) {
      $("exam-rule-pass-lbl").textContent = tr("exam_rule_pass", { pct: passPct });
    }
  }

  async function handleSaveBackupFile() {
    const fb = $("settings-backup-feedback");
    try {
      const payload = await apiFetch("/api/backup/export");
      const jsonStr = JSON.stringify(payload, null, 2);
      const dateTag = new Date().toISOString().slice(0, 10);
      const filename = `sachkunde-nrw-backup-${dateTag}.json`;
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (fb) {
        fb.textContent = tr("backup_saved_ok");
        fb.className = "settings-feedback is-ok";
      }
    } catch (err) {
      if (fb) {
        fb.textContent = err.message;
        fb.className = "settings-feedback is-err";
      }
    }
  }

  async function handleLoadBackupFile(file) {
    const fb = $("settings-backup-feedback");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiFetch("/api/backup/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      if (res.settings) applySettingsToUI(res.settings);
      if (res.dashboard) renderDashboard(res.dashboard);
      if (fb) {
        fb.textContent = tr("backup_loaded_ok");
        fb.className = "settings-feedback is-ok";
      }
    } catch (err) {
      if (fb) {
        fb.textContent = tr("backup_invalid");
        fb.className = "settings-feedback is-err";
      }
    }
  }

  async function loadSettings() {
    try {
      const data = await apiFetch("/api/settings");
      applySettingsToUI(data);
    } catch (err) {
      console.error("Failed to load settings:", err);
    }
  }

  async function saveSettingPatch(patch) {
    const statusEl = $("settings-save-status");
    if (statusEl) statusEl.textContent = tr("settings_saving");
    try {
      const updated = await apiFetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      applySettingsToUI(updated);
      if (statusEl) statusEl.textContent = tr("settings_saved");
    } catch (err) {
      if (statusEl) statusEl.textContent = tr("settings_save_failed");
      alert(err.message);
    }
  }

  async function handleSettingsReset() {
    if ($("chk-clear-bookmarks") && $("setting-reset-bookmarks")) {
      $("chk-clear-bookmarks").checked = Boolean($("setting-reset-bookmarks").checked);
    }
    if ($("chk-clear-exam-history") && $("setting-reset-exam-history")) {
      $("chk-clear-exam-history").checked = Boolean($("setting-reset-exam-history").checked);
    }
    openModal("modal-reset");
  }

  document.addEventListener("DOMContentLoaded", () => {
    applyTheme(getPreferredTheme());
    bindEvents();
    loadSettings().then(() => {
      loadDashboard();
    });
  });
})();
