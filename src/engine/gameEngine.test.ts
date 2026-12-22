import { describe, expect, it } from 'vitest';
import { CIVIL_CASES, type CivilCase } from '../data/civilCases';
import {
  advanceToNextCase,
  buildSessionFromProgress,
  calculateNextReview,
  createEmptyPersistedProgress,
  createInitialGameState,
  DEFAULT_BASE_QUESTION_SCORE,
  DEFAULT_MIN_QUESTION_SCORE,
  DEFAULT_WRONG_ANSWER_PENALTY,
  extractPersistedProgress,
  filterCasesByCategory,
  getCurrentCase,
  getCurrentProgress,
  getDueReviewCases,
  getLearningStatusCounts,
  getReviewTier,
  getWrongCasesForReview,
  normalizeConfig,
  restartFromBeginning,
  restartWrongCasesOnly,
  REVIEW_INTERVAL_CLEAN_MS,
  REVIEW_INTERVAL_HINT_MULTI_MS,
  REVIEW_INTERVAL_HINT_ONE_MS,
  REVIEW_INTERVAL_WRONG_MS,
  sanitizeNonNegativeInt,
  STORAGE_VERSION,
  submitAnswer,
  unlockHint,
  validateCivilCases,
} from './gameEngine';
import {
  clearProgress,
  LEGACY_STORAGE_KEY_V1,
  loadProgress,
  saveProgress,
  STORAGE_KEY,
  type StorageLike,
} from './storage';

function createMemoryStorage(initial?: Record<string, string>): StorageLike {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('civilCases data integrity (35 cases)', () => {
  it('validates all 35 civil law cases with zero errors and balanced answers', () => {
    expect(CIVIL_CASES).toHaveLength(35);
    const result = validateCivilCases(CIVIL_CASES);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);

    const counts = { A: 0, B: 0, C: 0, D: 0 };
    for (const item of CIVIL_CASES) {
      counts[item.correctChoiceId] += 1;
    }
    expect(counts.A).toBeGreaterThanOrEqual(8);
    expect(counts.B).toBeGreaterThanOrEqual(8);
    expect(counts.C).toBeGreaterThanOrEqual(8);
    expect(counts.D).toBeGreaterThanOrEqual(8);
  });

  it('rejects cases containing legal jargon or article numbers in question/choices', () => {
    const pollutedCase: CivilCase = {
      ...CIVIL_CASES[0],
      id: 'case-bad',
      caseNumber: 'No. 099',
      question: '민법 제109조에 따라 착오 취소가 가능한가?',
    };
    const result = validateCivilCases([pollutedCase]);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('법률 용어'))).toBe(true);
  });

  it('verifies every case has a non-empty imageScene and rejects empty imageScene', () => {
    for (const item of CIVIL_CASES) {
      expect(typeof item.imageScene).toBe('string');
      expect(item.imageScene.trim().length).toBeGreaterThan(0);
    }

    const missingSceneCase: CivilCase = {
      ...CIVIL_CASES[0],
      id: 'case-no-scene',
      caseNumber: 'No. 098',
      imageScene: '   ',
    };
    const result = validateCivilCases([missingSceneCase]);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('imageScene'))).toBe(true);
  });

  it('rejects duplicate ids, duplicate case numbers, and invalid hint costs', () => {
    const duplicateCase: CivilCase = {
      ...CIVIL_CASES[0],
      hints: [
        { ...CIVIL_CASES[0].hints[0], cost: -1 },
        CIVIL_CASES[0].hints[1],
        CIVIL_CASES[0].hints[2],
      ],
    };
    const result = validateCivilCases([CIVIL_CASES[0], duplicateCase]);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });
});

describe('gameEngine numeric guards (negative & NaN prevention)', () => {
  it('sanitizes negative, NaN, and Infinity values safely', () => {
    expect(sanitizeNonNegativeInt(-50, 10)).toBe(0);
    expect(sanitizeNonNegativeInt(Number.NaN, 10)).toBe(10);
    expect(sanitizeNonNegativeInt(Number.POSITIVE_INFINITY, 10)).toBe(10);
    expect(sanitizeNonNegativeInt(3.9, 0)).toBe(3);
  });

  it('normalizes invalid config values without producing negative or NaN state', () => {
    const config = normalizeConfig({
      baseQuestionScore: Number.NaN,
      wrongAnswerPenalty: Number.POSITIVE_INFINITY,
      minQuestionScore: 9999,
    });
    expect(config.baseQuestionScore).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(config.wrongAnswerPenalty).toBe(DEFAULT_WRONG_ANSWER_PENALTY);
    expect(config.minQuestionScore).toBe(config.baseQuestionScore);
  });
});

describe('gameEngine answer judgment & score floor', () => {
  it('awards full potential score on first-try clean answer and schedules 5-day review', () => {
    const now = 1_700_000_000_000;
    const state = createInitialGameState(CIVIL_CASES);
    const current = getCurrentCase(state)!;

    const result = submitAnswer(state, current.correctChoiceId, now);
    expect(result.outcome).toBe('correct');
    expect(result.scoreDelta).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(result.state.phase).toBe('resolved');
    expect(result.state.totalScore).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(getCurrentProgress(result.state)?.solved).toBe(true);
    expect(getCurrentProgress(result.state)?.wrongAttempts).toBe(0);
    expect(result.state.reviewByCaseId[current.id]).toEqual({
      nextReviewAt: now + REVIEW_INTERVAL_CLEAN_MS,
      wrongCount: 0,
      hintUsedCount: 0,
      lastWrongAttempts: 0,
      lastHintsUsed: 0,
      streak: 1,
      lastSolvedAt: now,
    });
  });

  it('deducts score on wrong answer without spoiling and enforces minimum score floor', () => {
    const now = 1_700_000_000_000;
    let state = createInitialGameState(CIVIL_CASES, {
      baseQuestionScore: 100,
      wrongAnswerPenalty: 30,
      minQuestionScore: 20,
    });
    const current = getCurrentCase(state)!;
    const wrongChoices = current.choices
      .filter((c) => c.id !== current.correctChoiceId)
      .map((c) => c.id);

    // 1st wrong: 100 -> 70
    let res = submitAnswer(state, wrongChoices[0], now);
    expect(res.outcome).toBe('wrong');
    expect(res.scoreDelta).toBe(-30);
    expect(res.state.phase).toBe('playing');
    expect(res.state.currentCasePotentialScore).toBe(70);
    expect(res.state.totalScore).toBe(0);
    state = res.state;

    // 2nd wrong: 70 -> 40
    res = submitAnswer(state, wrongChoices[1], now);
    expect(res.state.currentCasePotentialScore).toBe(40);
    state = res.state;

    // 3rd wrong: 40 -> 20 (hits floor)
    res = submitAnswer(state, wrongChoices[2], now);
    expect(res.scoreDelta).toBe(-20);
    expect(res.state.currentCasePotentialScore).toBe(DEFAULT_MIN_QUESTION_SCORE);
    state = res.state;

    // 4th wrong: remains at floor 20, never negative
    res = submitAnswer(state, wrongChoices[0], now);
    expect(res.scoreDelta).toBe(0);
    expect(res.state.currentCasePotentialScore).toBe(DEFAULT_MIN_QUESTION_SCORE);
    expect(res.state.totalScore).toBeGreaterThanOrEqual(0);
    state = res.state;

    // Solving afterwards awards guaranteed minimum floor & schedules 10-minute intensive review
    const solved = submitAnswer(state, current.correctChoiceId, now);
    expect(solved.outcome).toBe('correct');
    expect(solved.scoreDelta).toBe(DEFAULT_MIN_QUESTION_SCORE);
    expect(solved.state.totalScore).toBe(DEFAULT_MIN_QUESTION_SCORE);
    expect(solved.state.reviewByCaseId[current.id]?.nextReviewAt).toBe(
      now + REVIEW_INTERVAL_WRONG_MS,
    );
    expect(getReviewTier(solved.state.reviewByCaseId[current.id]!)).toBe('intensive');
  });

  it('ignores answers submitted outside playing phase', () => {
    const state = createInitialGameState(CIVIL_CASES);
    const current = getCurrentCase(state)!;
    const resolved = submitAnswer(state, current.correctChoiceId, 1000).state;
    const secondTry = submitAnswer(resolved, current.correctChoiceId, 1000);
    expect(secondTry.outcome).toBe('ignored');
    expect(secondTry.state.totalScore).toBe(resolved.totalScore);
  });
});

describe('gameEngine unlimited sequential hints & counting', () => {
  it('allows opening all 3 hint stages sequentially without coin limits and prevents duplicate counting', () => {
    const state = createInitialGameState(CIVIL_CASES);

    // Cannot skip stage 1
    const skipped = unlockHint(state, 2);
    expect(skipped.status).toBe('locked_previous_stage');
    expect(skipped.state.totalHintsUsed).toBe(0);

    // Unlock stage 1
    const h1 = unlockHint(state, 1);
    expect(h1.status).toBe('unlocked');
    expect(h1.hint?.stage).toBe(1);
    expect(h1.state.totalHintsUsed).toBe(1);

    // Re-opening stage 1 does NOT increment usage
    const h1Again = unlockHint(h1.state, 1);
    expect(h1Again.status).toBe('already_unlocked');
    expect(h1Again.hint?.stage).toBe(1);
    expect(h1Again.state.totalHintsUsed).toBe(1);

    // Unlock stage 2 & 3 without any coin cap
    const h2 = unlockHint(h1Again.state, 2);
    expect(h2.status).toBe('unlocked');
    expect(h2.state.totalHintsUsed).toBe(2);

    const h3 = unlockHint(h2.state, 3);
    expect(h3.status).toBe('unlocked');
    expect(h3.state.totalHintsUsed).toBe(3);
    expect(getCurrentProgress(h3.state)?.unlockedHintStages).toEqual([1, 2, 3]);
  });
});

describe('gameEngine spaced repetition intervals, priority sorting & category filtering', () => {
  it('computes 5d*streak (max 4x) / 2d / 1d / 10m intervals accurately', () => {
    const now = 1_700_000_000_000;

    // 1) Clean first-try without hints -> 5 days, streak 1
    const clean1 = calculateNextReview(undefined, { wrongAttempts: 0, hintsUsed: 0 }, now);
    expect(clean1.nextReviewAt).toBe(now + REVIEW_INTERVAL_CLEAN_MS);
    expect(clean1.streak).toBe(1);
    expect(getReviewTier(clean1)).toBe('perfect');

    // 2) Streak caps multiplier at 4x (20 days)
    const clean5 = calculateNextReview(
      { ...clean1, streak: 4 },
      { wrongAttempts: 0, hintsUsed: 0 },
      now,
    );
    expect(clean5.nextReviewAt).toBe(now + REVIEW_INTERVAL_CLEAN_MS * 4);
    expect(clean5.streak).toBe(5);

    // 3) First-try + 1 hint -> 2 days (보통)
    const hint1 = calculateNextReview(undefined, { wrongAttempts: 0, hintsUsed: 1 }, now);
    expect(hint1.nextReviewAt).toBe(now + REVIEW_INTERVAL_HINT_ONE_MS);
    expect(hint1.hintUsedCount).toBe(1);
    expect(hint1.streak).toBe(0);
    expect(getReviewTier(hint1)).toBe('normal');

    // 4) First-try + 2~3 hints -> 1 day (취약 쟁점)
    const hint2 = calculateNextReview(hint1, { wrongAttempts: 0, hintsUsed: 3 }, now);
    expect(hint2.nextReviewAt).toBe(now + REVIEW_INTERVAL_HINT_MULTI_MS);
    expect(hint2.hintUsedCount).toBe(3);
    expect(getReviewTier(hint2)).toBe('weak');

    // 5) Wrong >= 1 -> 10 minutes (집중 복습)
    const wrong = calculateNextReview(hint2, { wrongAttempts: 2, hintsUsed: 1 }, now);
    expect(wrong.nextReviewAt).toBe(now + REVIEW_INTERVAL_WRONG_MS);
    expect(wrong.wrongCount).toBe(2);
    expect(wrong.hintUsedCount).toBe(3);
    expect(getReviewTier(wrong)).toBe('intensive');

    // Learning status counts summary
    const summary = getLearningStatusCounts({
      'case-001': clean1,
      'case-002': hint1,
      'case-003': hint2,
      'case-004': wrong,
    });
    expect(summary).toEqual({ perfect: 1, normal: 1, weak: 2 });
  });

  it('filters cases accurately by category (민법총칙 13 / 채권총론 11 / 채권각론 11)', () => {
    expect(filterCasesByCategory(CIVIL_CASES, '전체')).toHaveLength(35);
    expect(filterCasesByCategory(CIVIL_CASES, '민법총칙')).toHaveLength(13);
    expect(filterCasesByCategory(CIVIL_CASES, '채권총론')).toHaveLength(11);
    expect(filterCasesByCategory(CIVIL_CASES, '채권각론')).toHaveLength(11);
  });

  it('sorts due review cases by wrongCount desc, then hintUsedCount desc, then nextReviewAt asc', () => {
    const baseNow = 1_700_000_000_000;
    const persisted = {
      ...createEmptyPersistedProgress(),
      solvedCaseIds: ['case-001', 'case-002', 'case-003', 'case-004'],
      reviewByCaseId: {
        'case-001': {
          nextReviewAt: baseNow - 5000,
          wrongCount: 0,
          hintUsedCount: 2,
          lastWrongAttempts: 0,
          lastHintsUsed: 2,
          streak: 0,
          lastSolvedAt: baseNow - 100000,
        },
        'case-002': {
          nextReviewAt: baseNow - 1000,
          wrongCount: 2,
          hintUsedCount: 1,
          lastWrongAttempts: 2,
          lastHintsUsed: 1,
          streak: 0,
          lastSolvedAt: baseNow - 100000,
        },
        'case-003': {
          nextReviewAt: baseNow - 2000,
          wrongCount: 2,
          hintUsedCount: 3,
          lastWrongAttempts: 1,
          lastHintsUsed: 3,
          streak: 0,
          lastSolvedAt: baseNow - 100000,
        },
        'case-004': {
          nextReviewAt: baseNow + 999999, // not due yet
          wrongCount: 5,
          hintUsedCount: 3,
          lastWrongAttempts: 5,
          lastHintsUsed: 3,
          streak: 0,
          lastSolvedAt: baseNow,
        },
      },
    };

    const due = getDueReviewCases(CIVIL_CASES, persisted.reviewByCaseId, baseNow, '전체');
    // case-003 (wrong 2, hint 3) > case-002 (wrong 2, hint 1) > case-001 (wrong 0, hint 2)
    expect(due.map((c) => c.id)).toEqual(['case-003', 'case-002', 'case-001']);

    const reviewSession = buildSessionFromProgress(CIVIL_CASES, persisted, {
      category: '민법총칙',
      mode: 'review_due',
      now: baseNow,
    });
    expect(reviewSession.queueCaseIds).toEqual(['case-003', 'case-002', 'case-001']);
    expect(reviewSession.playMode).toBe('review_due');
  });
});

describe('storage persistence, v1 migration & corrupted data fallback', () => {
  it('saves and restores v2 progress cleanly', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    let state = createInitialGameState(CIVIL_CASES);
    const firstCase = getCurrentCase(state)!;
    state = unlockHint(state, 1).state;
    state = submitAnswer(state, firstCase.correctChoiceId, now).state;

    const snapshot = extractPersistedProgress(state);
    expect(saveProgress(snapshot, storage)).toBe(true);

    const restored = loadProgress(CIVIL_CASES, storage);
    expect(restored.version).toBe(STORAGE_VERSION);
    expect(restored.totalScore).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(restored.totalHintsUsed).toBe(1);
    expect(restored.solvedCaseIds).toEqual([firstCase.id]);
    expect(restored.reviewByCaseId[firstCase.id]?.nextReviewAt).toBe(
      now + REVIEW_INTERVAL_HINT_ONE_MS,
    );
    expect(restored.reviewByCaseId[firstCase.id]?.hintUsedCount).toBe(1);

    expect(clearProgress(storage)).toBe(true);
    expect(loadProgress(CIVIL_CASES, storage)).toEqual(createEmptyPersistedProgress());
  });

  it('migrates legacy v1 localStorage data safely to v2', () => {
    const legacyStorage = createMemoryStorage({
      [LEGACY_STORAGE_KEY_V1]: JSON.stringify({
        version: 1,
        totalScore: 300,
        hintCoins: 12,
        totalHintsUsed: 3,
        solvedCaseIds: ['case-001', 'case-002'],
        wrongCaseIds: ['case-002'],
        reviewByCaseId: {
          'case-002': {
            nextReviewAt: 123456,
            wrongCount: 2,
            streak: 0,
            lastSolvedAt: 100000,
          },
        },
      }),
    });

    const migrated = loadProgress(CIVIL_CASES, legacyStorage);
    expect(migrated.version).toBe(STORAGE_VERSION);
    expect(migrated.totalScore).toBe(300);
    expect(migrated.totalHintsUsed).toBe(3);
    expect(migrated.solvedCaseIds).toEqual(['case-001', 'case-002']);
    expect(migrated.reviewByCaseId['case-002']?.wrongCount).toBe(2);
    expect(migrated.reviewByCaseId['case-002']?.hintUsedCount).toBe(0);
    expect(legacyStorage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('falls back safely on corrupted JSON, wrong version, or invalid values', () => {
    const corruptJsonStorage = createMemoryStorage({
      [STORAGE_KEY]: '{broken-json',
    });
    expect(loadProgress(CIVIL_CASES, corruptJsonStorage)).toEqual(
      createEmptyPersistedProgress(),
    );

    const wrongVersionStorage = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        version: 999,
        totalScore: 500,
      }),
    });
    expect(loadProgress(CIVIL_CASES, wrongVersionStorage)).toEqual(
      createEmptyPersistedProgress(),
    );

    const malformedFieldsStorage = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        version: STORAGE_VERSION,
        totalScore: -999,
        totalHintsUsed: null,
        solvedCaseIds: ['case-001', 'non-existent-id', 'case-001'],
        wrongCaseIds: [123, 'case-002'],
        reviewByCaseId: {
          'case-001': { nextReviewAt: -10, wrongCount: -3, hintUsedCount: 99, streak: -1 },
          'case-002': {
            nextReviewAt: 123456,
            wrongCount: 2,
            hintUsedCount: 10,
            lastWrongAttempts: 1,
            lastHintsUsed: 5,
            streak: 0,
            lastSolvedAt: 100000,
          },
        },
      }),
    });
    const sanitized = loadProgress(CIVIL_CASES, malformedFieldsStorage);
    expect(sanitized.totalScore).toBe(0);
    expect(sanitized.totalHintsUsed).toBe(0);
    expect(sanitized.solvedCaseIds).toEqual(['case-001']);
    expect(sanitized.wrongCaseIds).toEqual(['case-002']);
    expect(sanitized.reviewByCaseId['case-001']).toBeUndefined();
    expect(sanitized.reviewByCaseId['case-002']).toEqual({
      nextReviewAt: 123456,
      wrongCount: 2,
      hintUsedCount: 3,
      lastWrongAttempts: 1,
      lastHintsUsed: 3,
      streak: 0,
      lastSolvedAt: 100000,
    });
  });
});

describe('gameEngine progression & review queue', () => {
  it('completes a 5-case run, lists wrong cases for review, and supports wrong-only / full restart', () => {
    const fiveCases = CIVIL_CASES.slice(0, 5);
    let state = createInitialGameState(fiveCases);

    for (let i = 0; i < fiveCases.length; i += 1) {
      const current = getCurrentCase(state)!;
      if (i === 1 || i === 3) {
        const wrongChoice = current.choices.find((c) => c.id !== current.correctChoiceId)!;
        state = submitAnswer(state, wrongChoice.id, 1000 + i).state;
      }
      state = submitAnswer(state, current.correctChoiceId, 1000 + i).state;
      expect(state.phase).toBe('resolved');
      state = advanceToNextCase(state);
    }

    expect(state.phase).toBe('summary');
    const wrongReviewList = getWrongCasesForReview(state);
    expect(wrongReviewList.map((c) => c.id)).toEqual(['case-002', 'case-004']);

    const reviewState = restartWrongCasesOnly(state);
    expect(reviewState.phase).toBe('playing');
    expect(reviewState.isReviewMode).toBe(true);
    expect(reviewState.queueCaseIds).toEqual(['case-002', 'case-004']);
    expect(reviewState.totalScore).toBe(0);
    expect(getCurrentCase(reviewState)?.id).toBe('case-002');

    const freshState = restartFromBeginning(reviewState);
    expect(freshState.phase).toBe('playing');
    expect(freshState.isReviewMode).toBe(false);
    expect(freshState.queueCaseIds).toHaveLength(5);
    expect(getCurrentCase(freshState)?.id).toBe('case-001');
  });
});
