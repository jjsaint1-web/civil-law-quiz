import { describe, expect, it } from 'vitest';
import { CIVIL_CASES, type CivilCase } from '../data/civilCases';
import {
  advanceToNextCase,
  createInitialGameState,
  DEFAULT_BASE_QUESTION_SCORE,
  DEFAULT_MIN_QUESTION_SCORE,
  DEFAULT_WRONG_ANSWER_PENALTY,
  getCurrentCase,
  getCurrentProgress,
  getWrongCasesForReview,
  normalizeConfig,
  restartFromBeginning,
  restartWrongCasesOnly,
  sanitizeNonNegativeInt,
  submitAnswer,
  unlockHint,
  validateCivilCases,
} from './gameEngine';

describe('civilCases data integrity', () => {
  it('validates all 5 initial civil law cases with zero errors', () => {
    expect(CIVIL_CASES).toHaveLength(5);
    const result = validateCivilCases(CIVIL_CASES);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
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
      initialCoins: -5,
      baseQuestionScore: Number.NaN,
      wrongAnswerPenalty: Number.POSITIVE_INFINITY,
      minQuestionScore: 9999,
    });
    expect(config.initialCoins).toBe(0);
    expect(config.baseQuestionScore).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(config.wrongAnswerPenalty).toBe(DEFAULT_WRONG_ANSWER_PENALTY);
    expect(config.minQuestionScore).toBe(config.baseQuestionScore);
  });
});

describe('gameEngine answer judgment & score floor', () => {
  it('awards full potential score on first-try correct answer and transitions to resolved', () => {
    const state = createInitialGameState(CIVIL_CASES);
    const current = getCurrentCase(state)!;

    const result = submitAnswer(state, current.correctChoiceId);
    expect(result.outcome).toBe('correct');
    expect(result.scoreDelta).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(result.state.phase).toBe('resolved');
    expect(result.state.totalScore).toBe(DEFAULT_BASE_QUESTION_SCORE);
    expect(getCurrentProgress(result.state)?.solved).toBe(true);
    expect(getCurrentProgress(result.state)?.wrongAttempts).toBe(0);
  });

  it('deducts score on wrong answer without spoiling and enforces minimum score floor', () => {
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
    let res = submitAnswer(state, wrongChoices[0]);
    expect(res.outcome).toBe('wrong');
    expect(res.scoreDelta).toBe(-30);
    expect(res.state.phase).toBe('playing');
    expect(res.state.currentCasePotentialScore).toBe(70);
    expect(res.state.totalScore).toBe(0);
    state = res.state;

    // 2nd wrong: 70 -> 40
    res = submitAnswer(state, wrongChoices[1]);
    expect(res.state.currentCasePotentialScore).toBe(40);
    state = res.state;

    // 3rd wrong: 40 -> 20 (hits floor)
    res = submitAnswer(state, wrongChoices[2]);
    expect(res.scoreDelta).toBe(-20);
    expect(res.state.currentCasePotentialScore).toBe(DEFAULT_MIN_QUESTION_SCORE);
    state = res.state;

    // 4th wrong: remains at floor 20, never negative
    res = submitAnswer(state, wrongChoices[0]);
    expect(res.scoreDelta).toBe(0);
    expect(res.state.currentCasePotentialScore).toBe(DEFAULT_MIN_QUESTION_SCORE);
    expect(res.state.totalScore).toBeGreaterThanOrEqual(0);
    state = res.state;

    // Solving afterwards awards guaranteed minimum floor
    const solved = submitAnswer(state, current.correctChoiceId);
    expect(solved.outcome).toBe('correct');
    expect(solved.scoreDelta).toBe(DEFAULT_MIN_QUESTION_SCORE);
    expect(solved.state.totalScore).toBe(DEFAULT_MIN_QUESTION_SCORE);
  });

  it('ignores answers submitted outside playing phase', () => {
    const state = createInitialGameState(CIVIL_CASES);
    const current = getCurrentCase(state)!;
    const resolved = submitAnswer(state, current.correctChoiceId).state;
    const secondTry = submitAnswer(resolved, current.correctChoiceId);
    expect(secondTry.outcome).toBe('ignored');
    expect(secondTry.state.totalScore).toBe(resolved.totalScore);
  });
});

describe('gameEngine hints (sequential unlock, no duplicate deduction, insufficient coins)', () => {
  it('unlocks hints sequentially and prevents duplicate coin deduction', () => {
    const state = createInitialGameState(CIVIL_CASES, { initialCoins: 5 });

    // Cannot skip stage 1
    const skipped = unlockHint(state, 2);
    expect(skipped.status).toBe('locked_previous_stage');
    expect(skipped.state.hintCoins).toBe(5);

    // Unlock stage 1
    const h1 = unlockHint(state, 1);
    expect(h1.status).toBe('unlocked');
    expect(h1.hint?.stage).toBe(1);
    expect(h1.state.hintCoins).toBe(4);
    expect(h1.state.totalHintsUsed).toBe(1);

    // Re-unlocking stage 1 does NOT deduct coins or increment usage
    const h1Again = unlockHint(h1.state, 1);
    expect(h1Again.status).toBe('already_unlocked');
    expect(h1Again.hint?.stage).toBe(1);
    expect(h1Again.state.hintCoins).toBe(4);
    expect(h1Again.state.totalHintsUsed).toBe(1);

    // Unlock stage 2
    const h2 = unlockHint(h1Again.state, 2);
    expect(h2.status).toBe('unlocked');
    expect(h2.state.hintCoins).toBe(3);
    expect(h2.state.totalHintsUsed).toBe(2);
  });

  it('blocks hint unlock when coins are insufficient and never goes negative', () => {
    const state = createInitialGameState(CIVIL_CASES, { initialCoins: 0 });
    const res = unlockHint(state, 1);
    expect(res.status).toBe('insufficient_coins');
    expect(res.hint).toBeNull();
    expect(res.state.hintCoins).toBe(0);
    expect(res.state.totalHintsUsed).toBe(0);
  });
});

describe('gameEngine progression & review queue', () => {
  it('completes all 5 cases, lists wrong cases for review, and supports wrong-only / full restart', () => {
    let state = createInitialGameState(CIVIL_CASES);

    for (let i = 0; i < CIVIL_CASES.length; i += 1) {
      const current = getCurrentCase(state)!;
      // Intentionally get case 2 (index 1) and case 4 (index 3) wrong once
      if (i === 1 || i === 3) {
        const wrongChoice = current.choices.find((c) => c.id !== current.correctChoiceId)!;
        state = submitAnswer(state, wrongChoice.id).state;
      }
      state = submitAnswer(state, current.correctChoiceId).state;
      expect(state.phase).toBe('resolved');
      state = advanceToNextCase(state);
    }

    expect(state.phase).toBe('summary');
    const wrongReviewList = getWrongCasesForReview(state);
    expect(wrongReviewList.map((c) => c.id)).toEqual(['case-002', 'case-004']);

    // Restart wrong cases only
    const reviewState = restartWrongCasesOnly(state);
    expect(reviewState.phase).toBe('playing');
    expect(reviewState.isReviewMode).toBe(true);
    expect(reviewState.queueCaseIds).toEqual(['case-002', 'case-004']);
    expect(reviewState.totalScore).toBe(0);
    expect(getCurrentCase(reviewState)?.id).toBe('case-002');

    // Restart from beginning
    const freshState = restartFromBeginning(reviewState);
    expect(freshState.phase).toBe('playing');
    expect(freshState.isReviewMode).toBe(false);
    expect(freshState.queueCaseIds).toHaveLength(5);
    expect(getCurrentCase(freshState)?.id).toBe('case-001');
  });
});
