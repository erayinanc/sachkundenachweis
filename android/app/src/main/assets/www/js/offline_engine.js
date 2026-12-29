/* Offline Study Engine (100% browser/Android localStorage port of sachkunde/engine.py) */
(() => {
  "use strict";

  const STORAGE_KEY = "sachkunde_nrw_progress_v1";
  const EXAM_HISTORY_KEY = "sachkunde_nrw_exam_history_v1";
  const SETTINGS_KEY = "sachkunde_nrw_settings_v1";
  const DEFAULT_SETTINGS = {
    mastery_target: 2,
    show_german: true,
    shuffle_options: true,
    ui_language: "de",
    exam_question_count: 30,
    exam_duration_minutes: 20,
    exam_pass_pct: 67,
  };
  const WEIGHT_FAILED = 4;
  const WEIGHT_IN_PROGRESS = 2;
  const WEIGHT_UNSEEN = 2;
  const DEFAULT_COOLDOWN = 3;
  const PICTURE_IDS = [6, 16, 26, 46, 56, 65, 75];

  let questionsCache = null;
  let questionsById = null;

  function utcNowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function defaultProgress() {
    return {
      consecutive_correct: 0,
      total_attempts: 0,
      total_correct: 0,
      total_wrong: 0,
      needs_remediation: false,
      last_result: null,
      last_answered_at: null,
      mastered_at: null,
      is_bookmarked: false,
      bookmarked_at: null,
    };
  }

  function loadProgressMap() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_err) {
      return {};
    }
  }

  function saveProgressMap(map) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  }

  function loadSettings() {
    const out = { ...DEFAULT_SETTINGS };
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          if (Number.isInteger(parsed.mastery_target)) {
            out.mastery_target = Math.max(1, Math.min(5, parsed.mastery_target));
          }
          if (typeof parsed.show_german === "boolean") {
            out.show_german = parsed.show_german;
          }
          if (typeof parsed.shuffle_options === "boolean") {
            out.shuffle_options = parsed.shuffle_options;
          }
          if (parsed.ui_language === "de" || parsed.ui_language === "en") {
            out.ui_language = parsed.ui_language;
          }
          if (Number.isInteger(parsed.exam_question_count)) {
            out.exam_question_count = Math.max(5, Math.min(197, parsed.exam_question_count));
          }
          if (Number.isInteger(parsed.exam_duration_minutes)) {
            out.exam_duration_minutes = Math.max(5, Math.min(120, parsed.exam_duration_minutes));
          }
          if (Number.isInteger(parsed.exam_pass_pct)) {
            out.exam_pass_pct = Math.max(50, Math.min(100, parsed.exam_pass_pct));
          }
        }
      }
    } catch (_err) {
      // ignore invalid stored settings
    }
    return out;
  }

  function saveSettings(settings) {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  function updateSettings(updates) {
    const current = loadSettings();
    if (!updates || typeof updates !== "object") {
      return current;
    }
    if ("mastery_target" in updates) {
      const val = updates.mastery_target;
      if (typeof val !== "number" || !Number.isInteger(val) || val < 1 || val > 5) {
        throw new Error("mastery_target must be an integer between 1 and 5.");
      }
      current.mastery_target = val;
    }
    if ("show_german" in updates) {
      if (typeof updates.show_german !== "boolean") {
        throw new Error("show_german must be a boolean.");
      }
      current.show_german = updates.show_german;
    }
    if ("shuffle_options" in updates) {
      if (typeof updates.shuffle_options !== "boolean") {
        throw new Error("shuffle_options must be a boolean.");
      }
      current.shuffle_options = updates.shuffle_options;
    }
    if ("ui_language" in updates) {
      if (updates.ui_language !== "en" && updates.ui_language !== "de") {
        throw new Error("ui_language must be 'en' or 'de'.");
      }
      current.ui_language = updates.ui_language;
    }
    if ("exam_question_count" in updates) {
      const val = updates.exam_question_count;
      if (typeof val !== "number" || !Number.isInteger(val) || val < 5 || val > 197) {
        throw new Error("exam_question_count must be an integer between 5 and 197.");
      }
      current.exam_question_count = val;
    }
    if ("exam_duration_minutes" in updates) {
      const val = updates.exam_duration_minutes;
      if (typeof val !== "number" || !Number.isInteger(val) || val < 5 || val > 120) {
        throw new Error("exam_duration_minutes must be an integer between 5 and 120.");
      }
      current.exam_duration_minutes = val;
    }
    if ("exam_pass_pct" in updates) {
      const val = updates.exam_pass_pct;
      if (typeof val !== "number" || !Number.isInteger(val) || val < 50 || val > 100) {
        throw new Error("exam_pass_pct must be an integer between 50 and 100.");
      }
      current.exam_pass_pct = val;
    }
    saveSettings(current);
    return current;
  }

  function getProgressFor(map, qid, masteryTarget = loadSettings().mastery_target) {
    const base = defaultProgress();
    const stored = map[String(qid)];
    if (!stored || typeof stored !== "object") return base;
    const streak = Math.max(0, Number(stored.consecutive_correct) || 0);
    return {
      consecutive_correct: streak,
      total_attempts: Math.max(0, Number(stored.total_attempts) || 0),
      total_correct: Math.max(0, Number(stored.total_correct) || 0),
      total_wrong: Math.max(0, Number(stored.total_wrong) || 0),
      needs_remediation: streak >= masteryTarget ? false : Boolean(stored.needs_remediation),
      last_result: stored.last_result || null,
      last_answered_at: stored.last_answered_at || null,
      mastered_at: stored.mastered_at || null,
      is_bookmarked: Boolean(stored.is_bookmarked),
      bookmarked_at: stored.bookmarked_at || null,
    };
  }

  function formatProgress(p, masteryTarget = loadSettings().mastery_target) {
    return {
      consecutive_correct: p.consecutive_correct,
      mastery_target: masteryTarget,
      is_mastered: p.consecutive_correct >= masteryTarget,
      total_attempts: p.total_attempts,
      total_correct: p.total_correct,
      total_wrong: p.total_wrong,
      needs_remediation: p.needs_remediation,
      last_result: p.last_result,
      last_answered_at: p.last_answered_at,
      mastered_at: p.mastered_at,
      is_bookmarked: p.is_bookmarked,
      bookmarked_at: p.bookmarked_at,
    };
  }

  function formatQuestion(q, includeAnswers) {
    const imgFile = q.image_filename || null;
    const out = {
      id: q.id,
      category_num: q.category_num,
      category_name: q.category_name,
      question_text: q.question_text,
      question_text_de: q.question_text_de || null,
      options: q.options,
      options_de: q.options_de || {},
      image_filename: imgFile,
      image_url: imgFile ? `images/${imgFile}` : null,
      image_available: Boolean(imgFile),
    };
    if (includeAnswers) {
      out.correct_answers = [...q.correct_answers].sort();
    }
    return out;
  }

  async function ensureLoaded() {
    if (questionsCache) return;
    const resp = await fetch("data/questions.json");
    if (!resp.ok) {
      throw new Error(`Failed to load bundled questions (${resp.status})`);
    }
    questionsCache = await resp.json();
    questionsById = new Map();
    for (const q of questionsCache) {
      questionsById.set(Number(q.id), q);
    }
  }

  function applyCooldown(items, excludeIds) {
    if (items.length <= 1 || !excludeIds.length) return items;
    const k = Math.min(DEFAULT_COOLDOWN, items.length - 1);
    const recent = new Set(excludeIds.slice(-k));
    const filtered = items.filter((item) => !recent.has(item.q.id));
    if (filtered.length > 0) return filtered;
    const lastId = excludeIds[excludeIds.length - 1];
    const fallback = items.filter((item) => item.q.id !== lastId);
    return fallback.length > 0 ? fallback : items;
  }

  function weightedChoice(items, weights) {
    let total = 0;
    for (const w of weights) total += w;
    let r = Math.random() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  function getDashboard() {
    const settings = loadSettings();
    const masteryTarget = settings.mastery_target;
    const map = loadProgressMap();
    const totalQuestions = questionsCache.length;
    let masteredCount = 0;
    let failedActiveCount = 0;
    let inProgressCount = 0;
    let unseenCount = 0;
    let previouslyMissedCount = 0;
    let bookmarkedCount = 0;
    let totalAttempts = 0;
    let totalCorrect = 0;
    let totalWrong = 0;

    const catMap = new Map();

    for (const q of questionsCache) {
      const p = getProgressFor(map, q.id, masteryTarget);
      if (!catMap.has(q.category_num)) {
        catMap.set(q.category_num, {
          category_num: q.category_num,
          category_name: q.category_name,
          total: 0,
          mastered: 0,
          in_progress: 0,
          failed_active: 0,
          unseen: 0,
        });
      }
      const cat = catMap.get(q.category_num);
      cat.total += 1;

      totalAttempts += p.total_attempts;
      totalCorrect += p.total_correct;
      totalWrong += p.total_wrong;
      if (p.total_wrong > 0) previouslyMissedCount += 1;
      if (p.is_bookmarked) bookmarkedCount += 1;

      if (p.consecutive_correct >= masteryTarget) {
        masteredCount += 1;
        cat.mastered += 1;
      } else if (p.needs_remediation) {
        failedActiveCount += 1;
        cat.failed_active += 1;
      } else if (p.consecutive_correct > 0) {
        inProgressCount += 1;
        cat.in_progress += 1;
      } else {
        unseenCount += 1;
        cat.unseen += 1;
      }
    }

    const categories = Array.from(catMap.values())
      .sort((a, b) => a.category_num - b.category_num)
      .map((cat) => ({
        ...cat,
        readiness_pct: cat.total ? Math.round((cat.mastered / cat.total) * 1000) / 10 : 0,
      }));

    return {
      overall: {
        total_questions: totalQuestions,
        mastery_target: masteryTarget,
        mastered_count: masteredCount,
        in_progress_count: inProgressCount,
        failed_active_count: failedActiveCount,
        unseen_count: unseenCount,
        previously_missed_count: previouslyMissedCount,
        bookmarked_count: bookmarkedCount,
        readiness_pct: totalQuestions ? Math.round((masteredCount / totalQuestions) * 1000) / 10 : 0,
        total_attempts: totalAttempts,
        total_correct: totalCorrect,
        total_wrong: totalWrong,
        accuracy_pct: totalAttempts ? Math.round((totalCorrect / totalAttempts) * 1000) / 10 : 0,
        is_exam_ready: totalQuestions > 0 && masteredCount === totalQuestions,
      },
      categories,
      images_status: {
        expected: PICTURE_IDS.length,
        available: PICTURE_IDS.length,
        missing_ids: [],
        all_present: true,
      },
    };
  }

  function loadExamHistory() {
    try {
      const raw = window.localStorage.getItem(EXAM_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  function saveExamHistory(items) {
    window.localStorage.setItem(EXAM_HISTORY_KEY, JSON.stringify(items.slice(0, 50)));
  }

  function selectNext(mode, excludeIds, categoryNum) {
    if (!["smart", "failed", "bookmarked", "category"].includes(mode)) {
      throw new Error(`Unsupported study mode: ${mode}`);
    }
    const masteryTarget = loadSettings().mastery_target;
    const map = loadProgressMap();
    const allItems = questionsCache.map((q) => ({ q, p: getProgressFor(map, q.id, masteryTarget) }));
    const unmastered = allItems.filter((it) => it.p.consecutive_correct < masteryTarget);
    const activeFailed = unmastered.filter((it) => it.p.needs_remediation);
    const bookmarked = allItems.filter((it) => it.p.is_bookmarked);

    if (mode === "category") {
      const cnum = Number(categoryNum);
      const catItems = allItems.filter((it) => it.q.category_num === cnum);
      if (catItems.length === 0) {
        throw new Error(`Unknown category: ${categoryNum}`);
      }
      const catName = catItems[0].q.category_name;
      const catUnmastered = catItems.filter(
        (it) => it.p.consecutive_correct < masteryTarget
      );
      const pool = catUnmastered.length > 0 ? catUnmastered : catItems;
      const candidates = applyCooldown(pool, excludeIds);
      const weights =
        catUnmastered.length > 0
          ? candidates.map((it) => {
              if (it.p.needs_remediation) return WEIGHT_FAILED;
              if (it.p.consecutive_correct > 0) return WEIGHT_IN_PROGRESS;
              return WEIGHT_UNSEEN;
            })
          : candidates.map((it) => (it.p.total_wrong > 0 ? 3 : 1));
      const chosen = weightedChoice(candidates, weights);
      return {
        mode: "category",
        category_num: cnum,
        category_name: catName,
        question: formatQuestion(chosen.q, false),
        progress: formatProgress(chosen.p, masteryTarget),
        pool_remaining: catUnmastered.length,
        failed_remaining: activeFailed.length,
        bookmarked_remaining: bookmarked.length,
        all_mastered: catUnmastered.length === 0,
        all_cleared: activeFailed.length === 0,
      };
    }

    if (mode === "bookmarked") {
      if (bookmarked.length === 0) {
        return {
          mode: "bookmarked",
          question: null,
          progress: null,
          pool_remaining: 0,
          failed_remaining: activeFailed.length,
          bookmarked_remaining: 0,
          all_mastered: unmastered.length === 0 && allItems.length > 0,
          all_cleared: true,
        };
      }
      const candidates = applyCooldown(bookmarked, excludeIds);
      const weights = candidates.map((it) =>
        it.p.consecutive_correct < masteryTarget ? 2 : 1
      );
      const chosen = weightedChoice(candidates, weights);
      return {
        mode: "bookmarked",
        question: formatQuestion(chosen.q, false),
        progress: formatProgress(chosen.p, masteryTarget),
        pool_remaining: bookmarked.length,
        failed_remaining: activeFailed.length,
        bookmarked_remaining: bookmarked.length,
        all_mastered: unmastered.length === 0 && allItems.length > 0,
        all_cleared: false,
      };
    }

    if (mode === "failed") {
      if (activeFailed.length === 0) {
        return {
          mode: "failed",
          question: null,
          progress: null,
          pool_remaining: 0,
          failed_remaining: 0,
          bookmarked_remaining: bookmarked.length,
          all_mastered: unmastered.length === 0 && allItems.length > 0,
          all_cleared: true,
        };
      }
      const candidates = applyCooldown(activeFailed, excludeIds);
      const weights = candidates.map((it) => 1 + Math.min(it.p.total_wrong, 5));
      const chosen = weightedChoice(candidates, weights);
      return {
        mode: "failed",
        question: formatQuestion(chosen.q, false),
        progress: formatProgress(chosen.p, masteryTarget),
        pool_remaining: activeFailed.length,
        failed_remaining: activeFailed.length,
        bookmarked_remaining: bookmarked.length,
        all_mastered: false,
        all_cleared: false,
      };
    }

    // Smart mode
    if (unmastered.length === 0) {
      const candidates = applyCooldown(allItems, excludeIds);
      const weights = candidates.map((it) => (it.p.total_wrong > 0 ? 3 : 1));
      const chosen = weightedChoice(candidates, weights);
      return {
        mode: "smart",
        question: formatQuestion(chosen.q, false),
        progress: formatProgress(chosen.p, masteryTarget),
        pool_remaining: 0,
        failed_remaining: 0,
        bookmarked_remaining: bookmarked.length,
        all_mastered: true,
        all_cleared: true,
      };
    }

    const candidates = applyCooldown(unmastered, excludeIds);
    const weights = candidates.map((it) => {
      if (it.p.needs_remediation) return WEIGHT_FAILED;
      if (it.p.consecutive_correct > 0) return WEIGHT_IN_PROGRESS;
      return WEIGHT_UNSEEN;
    });
    const chosen = weightedChoice(candidates, weights);
    return {
      mode: "smart",
      question: formatQuestion(chosen.q, false),
      progress: formatProgress(chosen.p, masteryTarget),
      pool_remaining: unmastered.length,
      failed_remaining: activeFailed.length,
      bookmarked_remaining: bookmarked.length,
      all_mastered: false,
      all_cleared: activeFailed.length === 0,
    };
  }

  function evaluateAnswer(questionId, selected) {
    const q = questionsById.get(Number(questionId));
    if (!q) throw new Error(`Question ${questionId} not found`);

    const normalized = Array.from(
      new Set((selected || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean))
    ).sort();
    if (normalized.length === 0) {
      throw new Error("Please select at least one answer option.");
    }
    for (const opt of normalized) {
      if (!(opt in q.options)) {
        throw new Error(`Invalid option ${opt} for question ${q.id}`);
      }
    }

    const correct = [...q.correct_answers].sort();
    const isCorrect =
      normalized.length === correct.length &&
      normalized.every((val, idx) => val === correct[idx]);

    const masteryTarget = loadSettings().mastery_target;
    const map = loadProgressMap();
    const prev = getProgressFor(map, q.id, masteryTarget);
    const now = utcNowIso();
    const wasMastered = prev.consecutive_correct >= masteryTarget;
    const wasFailed = prev.needs_remediation;

    let next;
    let newlyMastered = false;
    let clearedFromFailed = false;

    if (isCorrect) {
      const newStreak = prev.consecutive_correct + 1;
      newlyMastered = !wasMastered && newStreak >= masteryTarget;
      const newNeedsRem = newStreak >= masteryTarget ? false : wasFailed;
      clearedFromFailed = wasFailed && !newNeedsRem;
      next = {
        ...prev,
        consecutive_correct: newStreak,
        total_attempts: prev.total_attempts + 1,
        total_correct: prev.total_correct + 1,
        needs_remediation: newNeedsRem,
        last_result: "correct",
        last_answered_at: now,
        mastered_at: newlyMastered ? now : prev.mastered_at,
      };
    } else {
      next = {
        ...prev,
        consecutive_correct: 0,
        total_attempts: prev.total_attempts + 1,
        total_wrong: prev.total_wrong + 1,
        needs_remediation: true,
        last_result: "wrong",
        last_answered_at: now,
        mastered_at: null,
      };
    }

    map[String(q.id)] = next;
    saveProgressMap(map);

    return {
      question_id: q.id,
      is_correct: isCorrect,
      selected: normalized,
      correct_answers: correct,
      newly_mastered: newlyMastered,
      cleared_from_failed: clearedFromFailed,
      progress: formatProgress(next, masteryTarget),
    };
  }

  function getFailed(scope) {
    const map = loadProgressMap();
    const allItems = questionsCache.map((q) => ({ q, p: getProgressFor(map, q.id) }));
    const activeCount = allItems.filter((it) => it.p.needs_remediation).length;
    const allCount = allItems.filter((it) => it.p.total_wrong > 0).length;

    const filtered = allItems
      .filter((it) => (scope === "active" ? it.p.needs_remediation : it.p.total_wrong > 0))
      .sort((a, b) => {
        if (a.p.needs_remediation !== b.p.needs_remediation) {
          return a.p.needs_remediation ? -1 : 1;
        }
        if (b.p.total_wrong !== a.p.total_wrong) {
          return b.p.total_wrong - a.p.total_wrong;
        }
        const tA = a.p.last_answered_at || "";
        const tB = b.p.last_answered_at || "";
        if (tB !== tA) return tB.localeCompare(tA);
        return a.q.id - b.q.id;
      })
      .map((it) => ({
        question: formatQuestion(it.q, true),
        progress: formatProgress(it.p),
      }));

    return {
      scope,
      active_count: activeCount,
      all_count: allCount,
      items: filtered,
    };
  }

  function getBookmarks() {
    const map = loadProgressMap();
    const items = questionsCache
      .map((q) => ({ q, p: getProgressFor(map, q.id) }))
      .filter((it) => it.p.is_bookmarked)
      .sort((a, b) => {
        const tA = a.p.bookmarked_at || "";
        const tB = b.p.bookmarked_at || "";
        if (tB !== tA) return tB.localeCompare(tA);
        return a.q.id - b.q.id;
      })
      .map((it) => ({
        question: formatQuestion(it.q, true),
        progress: formatProgress(it.p),
      }));

    return {
      count: items.length,
      items,
    };
  }

  function toggleBookmark(questionId, explicit) {
    const q = questionsById.get(Number(questionId));
    if (!q) throw new Error(`Question ${questionId} not found`);

    const map = loadProgressMap();
    const prev = getProgressFor(map, q.id);
    const target = typeof explicit === "boolean" ? explicit : !prev.is_bookmarked;
    const ts = target ? utcNowIso() : null;

    map[String(q.id)] = {
      ...prev,
      is_bookmarked: target,
      bookmarked_at: ts,
    };
    saveProgressMap(map);

    let count = 0;
    for (const item of questionsCache) {
      if (getProgressFor(map, item.id).is_bookmarked) count += 1;
    }

    return {
      question_id: q.id,
      is_bookmarked: target,
      bookmarked_at: ts,
      bookmarked_count: count,
    };
  }

  function resetAllProgress(clearBookmarks, clearExamHistory = true) {
    const map = loadProgressMap();
    if (clearBookmarks) {
      saveProgressMap({});
    } else {
      const kept = {};
      for (const q of questionsCache) {
        const prev = getProgressFor(map, q.id);
        if (prev.is_bookmarked) {
          kept[String(q.id)] = {
            ...defaultProgress(),
            is_bookmarked: true,
            bookmarked_at: prev.bookmarked_at,
          };
        }
      }
      saveProgressMap(kept);
    }
    if (clearExamHistory) {
      saveExamHistory([]);
    }
    return { ok: true, dashboard: getDashboard() };
  }

  function exportProgressJson() {
    return JSON.stringify(
      {
        app: "sachkunde-nrw",
        version: 3,
        exported_at: utcNowIso(),
        settings: loadSettings(),
        progress: loadProgressMap(),
        exam_history: loadExamHistory(),
      },
      null,
      2
    );
  }

  function importProgressJson(rawText) {
    const parsed = JSON.parse(rawText);
    const incoming =
      parsed && parsed.app === "sachkunde-nrw" && parsed.progress && typeof parsed.progress === "object"
        ? parsed.progress
        : parsed;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
      throw new Error("Invalid backup JSON format.");
    }
    if (parsed && parsed.settings && typeof parsed.settings === "object") {
      try {
        updateSettings(parsed.settings);
      } catch (_err) {
        // ignore invalid imported settings
      }
    }
    const clean = {};
    for (const [key, val] of Object.entries(incoming)) {
      const qid = Number(key);
      if (questionsById.has(qid) && val && typeof val === "object") {
        clean[String(qid)] = getProgressFor({ [String(qid)]: val }, qid);
      }
    }
    saveProgressMap(clean);
    if (parsed && Array.isArray(parsed.exam_history)) {
      saveExamHistory(parsed.exam_history);
    }
    return getDashboard();
  }

  function startMockExam(count = null) {
    const settings = loadSettings();
    const targetCount = count != null ? Number(count) : settings.exam_question_count;
    const sampleSize = Math.min(Math.max(1, targetCount || settings.exam_question_count), questionsCache.length);
    const pool = [...questionsCache];
    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosen = pool.slice(0, sampleSize);
    const passPct = settings.exam_pass_pct;
    const passThreshold = Math.max(1, Math.min(sampleSize, Math.floor((sampleSize * passPct) / 100 + 0.5)));
    return {
      total_questions: sampleSize,
      duration_seconds: settings.exam_duration_minutes * 60,
      pass_threshold: passThreshold,
      pass_pct: passPct,
      questions: chosen.map((q) => formatQuestion(q, false)),
    };
  }

  function gradeMockExam(questionIds, answersMap, elapsedSeconds = 0, timedOut = false) {
    if (!Array.isArray(questionIds) || questionIds.length === 0) {
      throw new Error("question_ids must not be empty.");
    }
    const map = loadProgressMap();
    const answers = answersMap && typeof answersMap === "object" ? answersMap : {};
    const items = [];
    let correctCount = 0;
    let unansweredCount = 0;

    for (const rawId of questionIds) {
      const qid = Number(rawId);
      const q = questionsById.get(qid);
      if (!q) throw new Error(`Question ${qid} not found`);

      const qFormatted = formatQuestion(q, true);
      const rawSel = answers[String(qid)] || [];
      const selected = Array.from(
        new Set(
          (Array.isArray(rawSel) ? rawSel : [])
            .map((s) => String(s).trim().toUpperCase())
            .filter((s) => s in q.options)
        )
      ).sort();

      const correct = qFormatted.correct_answers;
      const isUnanswered = selected.length === 0;
      const isCorrect =
        !isUnanswered &&
        selected.length === correct.length &&
        selected.every((v, idx) => v === correct[idx]);

      if (isUnanswered) unansweredCount += 1;
      if (isCorrect) correctCount += 1;

      const prog = getProgressFor(map, qid);
      items.push({
        question: qFormatted,
        selected,
        is_correct: isCorrect,
        is_unanswered: isUnanswered,
        is_bookmarked: prog.is_bookmarked,
      });
    }

    const total = items.length;
    const passPct = loadSettings().exam_pass_pct;
    const passThreshold = Math.max(1, Math.min(total, Math.floor((total * passPct) / 100 + 0.5)));
    const scorePct = total ? Math.round((correctCount / total) * 1000) / 10 : 0;
    const passed = correctCount >= passThreshold;
    const safeElapsed = Math.max(0, Number(elapsedSeconds) || 0);
    const now = utcNowIso();

    const history = loadExamHistory();
    const prevTopId = history.length > 0 ? Number(history[0].id) || 0 : 0;
    const examId = Math.max(Date.now(), prevTopId + 1);
    const details = items.map((it) => ({
      id: it.question.id,
      selected: it.selected,
    }));
    history.unshift({
      id: examId,
      total_questions: total,
      correct_count: correctCount,
      unanswered_count: unansweredCount,
      pass_threshold: passThreshold,
      score_pct: scorePct,
      passed,
      elapsed_seconds: safeElapsed,
      timed_out: Boolean(timedOut),
      completed_at: now,
      details,
    });
    saveExamHistory(history);

    return {
      id: examId,
      total_questions: total,
      correct_count: correctCount,
      wrong_count: total - correctCount,
      unanswered_count: unansweredCount,
      pass_threshold: passThreshold,
      score_pct: scorePct,
      passed,
      elapsed_seconds: safeElapsed,
      timed_out: Boolean(timedOut),
      completed_at: now,
      items,
    };
  }

  function getExamHistory() {
    const history = loadExamHistory();
    let passedCount = 0;
    let bestPct = 0;
    for (const h of history) {
      if (h.passed) passedCount += 1;
      if (Number(h.score_pct) > bestPct) bestPct = Number(h.score_pct);
    }
    return {
      total_exams: history.length,
      passed_count: passedCount,
      best_score_pct: bestPct,
      items: history.slice(0, 10).map((h) => ({
        id: h.id,
        total_questions: h.total_questions,
        correct_count: h.correct_count,
        unanswered_count: h.unanswered_count,
        pass_threshold: h.pass_threshold,
        score_pct: h.score_pct,
        passed: Boolean(h.passed),
        elapsed_seconds: h.elapsed_seconds,
        timed_out: Boolean(h.timed_out),
        completed_at: h.completed_at,
        has_details: Array.isArray(h.details) && h.details.length > 0,
      })),
    };
  }

  function getExamDetail(examId) {
    const history = loadExamHistory();
    const record = history.find((h) => Number(h.id) === Number(examId));
    if (!record) {
      throw new Error(`Mock exam ${examId} not found`);
    }
    if (!Array.isArray(record.details) || record.details.length === 0) {
      throw new Error("Detailed answers were not saved for this older exam.");
    }
    const map = loadProgressMap();
    const items = [];
    for (const entry of record.details) {
      if (!entry || typeof entry !== "object") continue;
      const qid = Number(entry.id);
      const q = questionsById.get(qid);
      if (!q) continue;
      const qFormatted = formatQuestion(q, true);
      const rawSel = Array.isArray(entry.selected) ? entry.selected : [];
      const selected = Array.from(
        new Set(
          rawSel
            .map((s) => String(s).trim().toUpperCase())
            .filter((s) => s in q.options)
        )
      ).sort();
      const correct = qFormatted.correct_answers;
      const isUnanswered = selected.length === 0;
      const isCorrect =
        !isUnanswered &&
        selected.length === correct.length &&
        selected.every((v, idx) => v === correct[idx]);
      const prog = getProgressFor(map, qid);
      items.push({
        question: qFormatted,
        selected,
        is_correct: isCorrect,
        is_unanswered: isUnanswered,
        is_bookmarked: prog.is_bookmarked,
      });
    }
    const total = Number(record.total_questions) || items.length;
    const correctCount = Number(record.correct_count) || 0;
    return {
      id: record.id,
      total_questions: total,
      correct_count: correctCount,
      wrong_count: Math.max(0, total - correctCount),
      unanswered_count: Number(record.unanswered_count) || 0,
      pass_threshold: Number(record.pass_threshold) || 1,
      score_pct: Number(record.score_pct) || 0,
      passed: Boolean(record.passed),
      elapsed_seconds: Number(record.elapsed_seconds) || 0,
      timed_out: Boolean(record.timed_out),
      completed_at: record.completed_at || "",
      items,
    };
  }

  function searchQuestions(rawQuery) {
    const cleaned = String(rawQuery || "").trim();
    if (!cleaned) return { query: "", count: 0, items: [] };

    const idStr = cleaned.replace(/^[#qQ]+/, "").trim();
    const idQuery = /^\d+$/.test(idStr) ? Number(idStr) : null;
    const needle = cleaned.toLowerCase();
    const map = loadProgressMap();

    const items = [];
    for (const q of questionsCache) {
      let hit = idQuery !== null && q.id === idQuery;
      if (!hit) {
        const parts = [
          q.category_name,
          q.question_text,
          q.question_text_de || "",
          ...Object.values(q.options || {}),
          ...Object.values(q.options_de || {}),
        ];
        hit = parts.some((part) => String(part).toLowerCase().includes(needle));
      }
      if (hit) {
        items.push({
          question: formatQuestion(q, true),
          progress: formatProgress(getProgressFor(map, q.id)),
        });
      }
    }
    return { query: cleaned, count: items.length, items };
  }

  async function handle(url, options = {}) {
    await ensureLoaded();
    const method = (options.method || "GET").toUpperCase();
    const parsedUrl = new URL(url, "https://offline.local");
    const path = parsedUrl.pathname;

    if (method === "GET" && path === "/api/dashboard") {
      return getDashboard();
    }

    if (method === "GET" && path === "/api/study/next") {
      const mode = (parsedUrl.searchParams.get("mode") || "smart").toLowerCase();
      const rawEx = parsedUrl.searchParams.get("exclude") || "";
      const rawCat = parsedUrl.searchParams.get("category");
      const excludeIds = rawEx
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      return selectNext(mode, excludeIds, rawCat ? Number(rawCat) : undefined);
    }

    if (method === "POST" && path === "/api/study/answer") {
      const body = JSON.parse(options.body || "{}");
      return evaluateAnswer(body.question_id, body.selected);
    }

    if (method === "GET" && path === "/api/failed") {
      const scope = (parsedUrl.searchParams.get("scope") || "active").toLowerCase();
      return getFailed(scope);
    }

    if (method === "GET" && path === "/api/bookmarks") {
      return getBookmarks();
    }

    const bmMatch = path.match(/^\/api\/bookmarks\/(\d+)$/);
    if (method === "POST" && bmMatch) {
      const qid = Number(bmMatch[1]);
      const body = JSON.parse(options.body || "{}");
      const explicit = typeof body.bookmarked === "boolean" ? body.bookmarked : undefined;
      return toggleBookmark(qid, explicit);
    }

    if (method === "GET" && path === "/api/exam/start") {
      const rawCount = parsedUrl.searchParams.get("count");
      return startMockExam(rawCount !== null ? Number(rawCount) : null);
    }

    if (method === "POST" && path === "/api/exam/grade") {
      const body = JSON.parse(options.body || "{}");
      return gradeMockExam(body.question_ids, body.answers, body.elapsed_seconds, body.timed_out);
    }

    if (method === "GET" && path === "/api/exam/history") {
      return getExamHistory();
    }

    const examDetailMatch = path.match(/^\/api\/exam\/history\/(\d+)$/);
    if (method === "GET" && examDetailMatch) {
      return getExamDetail(Number(examDetailMatch[1]));
    }

    if (method === "GET" && path === "/api/questions/search") {
      const q = parsedUrl.searchParams.get("q") || "";
      return searchQuestions(q);
    }

    if (method === "GET" && path === "/api/settings") {
      return loadSettings();
    }

    if (method === "POST" && path === "/api/settings") {
      const body = JSON.parse(options.body || "{}");
      return updateSettings(body);
    }

    if (method === "POST" && path === "/api/progress/reset") {
      const body = JSON.parse(options.body || "{}");
      const clearExamHistory =
        typeof body.clear_exam_history === "boolean" ? body.clear_exam_history : true;
      return resetAllProgress(Boolean(body.clear_bookmarks), clearExamHistory);
    }

    throw new Error(`Unsupported offline endpoint: ${method} ${path}`);
  }

  window.SACHKUNDE_OFFLINE_API = {
    handle,
    exportProgressJson,
    importProgressJson,
  };
})();
