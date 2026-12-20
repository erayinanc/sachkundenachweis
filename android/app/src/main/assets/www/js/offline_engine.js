/* Offline Study Engine (100% browser/Android localStorage port of sachkunde/engine.py) */
(() => {
  "use strict";

  const STORAGE_KEY = "sachkunde_nrw_progress_v1";
  const MASTERY_STREAK_TARGET = 2;
  const WEIGHT_FAILED = 4;
  const WEIGHT_IN_PROGRESS = 2;
  const WEIGHT_UNSEEN = 2;
  const DEFAULT_COOLDOWN = 3;
  const PICTURE_IDS = [6, 16, 26, 46, 56, 65, 75];
  const MOCK_EXAM_QUESTION_COUNT = 30;
  const MOCK_EXAM_DURATION_SECONDS = 20 * 60;
  const MOCK_EXAM_PASS_RATIO = 0.8;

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

  function getProgressFor(map, qid) {
    const base = defaultProgress();
    const stored = map[String(qid)];
    if (!stored || typeof stored !== "object") return base;
    const streak = Math.max(0, Number(stored.consecutive_correct) || 0);
    return {
      consecutive_correct: streak,
      total_attempts: Math.max(0, Number(stored.total_attempts) || 0),
      total_correct: Math.max(0, Number(stored.total_correct) || 0),
      total_wrong: Math.max(0, Number(stored.total_wrong) || 0),
      needs_remediation: streak >= MASTERY_STREAK_TARGET ? false : Boolean(stored.needs_remediation),
      last_result: stored.last_result || null,
      last_answered_at: stored.last_answered_at || null,
      mastered_at: stored.mastered_at || null,
      is_bookmarked: Boolean(stored.is_bookmarked),
      bookmarked_at: stored.bookmarked_at || null,
    };
  }

  function formatProgress(p) {
    return {
      consecutive_correct: p.consecutive_correct,
      mastery_target: MASTERY_STREAK_TARGET,
      is_mastered: p.consecutive_correct >= MASTERY_STREAK_TARGET,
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
      const p = getProgressFor(map, q.id);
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

      if (p.consecutive_correct >= MASTERY_STREAK_TARGET) {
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
        mastery_target: MASTERY_STREAK_TARGET,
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

  function selectNext(mode, excludeIds) {
    if (!["smart", "failed", "bookmarked"].includes(mode)) {
      throw new Error(`Unsupported study mode: ${mode}`);
    }
    const map = loadProgressMap();
    const allItems = questionsCache.map((q) => ({ q, p: getProgressFor(map, q.id) }));
    const unmastered = allItems.filter((it) => it.p.consecutive_correct < MASTERY_STREAK_TARGET);
    const activeFailed = unmastered.filter((it) => it.p.needs_remediation);
    const bookmarked = allItems.filter((it) => it.p.is_bookmarked);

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
        it.p.consecutive_correct < MASTERY_STREAK_TARGET ? 2 : 1
      );
      const chosen = weightedChoice(candidates, weights);
      return {
        mode: "bookmarked",
        question: formatQuestion(chosen.q, false),
        progress: formatProgress(chosen.p),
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
        progress: formatProgress(chosen.p),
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
        progress: formatProgress(chosen.p),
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
      progress: formatProgress(chosen.p),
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

    const map = loadProgressMap();
    const prev = getProgressFor(map, q.id);
    const now = utcNowIso();
    const wasMastered = prev.consecutive_correct >= MASTERY_STREAK_TARGET;
    const wasFailed = prev.needs_remediation;

    let next;
    let newlyMastered = false;
    let clearedFromFailed = false;

    if (isCorrect) {
      const newStreak = prev.consecutive_correct + 1;
      newlyMastered = !wasMastered && newStreak >= MASTERY_STREAK_TARGET;
      const newNeedsRem = newStreak >= MASTERY_STREAK_TARGET ? false : wasFailed;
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
      progress: formatProgress(next),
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

  function resetAllProgress(clearBookmarks) {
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
    return { ok: true, dashboard: getDashboard() };
  }

  function exportProgressJson() {
    return JSON.stringify(
      {
        app: "sachkunde-nrw",
        version: 1,
        exported_at: utcNowIso(),
        progress: loadProgressMap(),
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
    const clean = {};
    for (const [key, val] of Object.entries(incoming)) {
      const qid = Number(key);
      if (questionsById.has(qid) && val && typeof val === "object") {
        clean[String(qid)] = getProgressFor({ [String(qid)]: val }, qid);
      }
    }
    saveProgressMap(clean);
    return getDashboard();
  }

  function startMockExam(count = MOCK_EXAM_QUESTION_COUNT) {
    const sampleSize = Math.min(Math.max(1, Number(count) || MOCK_EXAM_QUESTION_COUNT), questionsCache.length);
    const pool = [...questionsCache];
    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosen = pool.slice(0, sampleSize);
    const passThreshold = Math.max(1, Math.round(sampleSize * MOCK_EXAM_PASS_RATIO));
    return {
      total_questions: sampleSize,
      duration_seconds: MOCK_EXAM_DURATION_SECONDS,
      pass_threshold: passThreshold,
      questions: chosen.map((q) => formatQuestion(q, false)),
    };
  }

  function gradeMockExam(questionIds, answersMap) {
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
    const passThreshold = Math.max(1, Math.round(total * MOCK_EXAM_PASS_RATIO));
    return {
      total_questions: total,
      correct_count: correctCount,
      wrong_count: total - correctCount,
      unanswered_count: unansweredCount,
      pass_threshold: passThreshold,
      score_pct: total ? Math.round((correctCount / total) * 1000) / 10 : 0,
      passed: correctCount >= passThreshold,
      items,
    };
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
      const excludeIds = rawEx
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      return selectNext(mode, excludeIds);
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
      const count = Number(parsedUrl.searchParams.get("count")) || MOCK_EXAM_QUESTION_COUNT;
      return startMockExam(count);
    }

    if (method === "POST" && path === "/api/exam/grade") {
      const body = JSON.parse(options.body || "{}");
      return gradeMockExam(body.question_ids, body.answers);
    }

    if (method === "POST" && path === "/api/progress/reset") {
      const body = JSON.parse(options.body || "{}");
      return resetAllProgress(Boolean(body.clear_bookmarks));
    }

    throw new Error(`Unsupported offline endpoint: ${method} ${path}`);
  }

  window.SACHKUNDE_OFFLINE_API = {
    handle,
    exportProgressJson,
    importProgressJson,
  };
})();
