import type { CaseCategory, ChoiceId, CivilCase, HintStage } from '../data/civilCases';

export const DEFAULT_BASE_QUESTION_SCORE = 100;
export const DEFAULT_WRONG_ANSWER_PENALTY = 30;
export const DEFAULT_MIN_QUESTION_SCORE = 20;

export const MAX_HINTS_PER_CASE = 3;

export const REVIEW_INTERVAL_WRONG_MS = 10 * 60 * 1000; // 10분 (오답 1회 이상)
export const REVIEW_INTERVAL_HINT_MULTI_MS = 24 * 60 * 60 * 1000; // 1일 (힌트 2~3단계)
export const REVIEW_INTERVAL_HINT_ONE_MS = 2 * 24 * 60 * 60 * 1000; // 2일 (힌트 1단계만)
export const REVIEW_INTERVAL_CLEAN_MS = 5 * 24 * 60 * 60 * 1000; // 5일 × 연속 횟수 (최대 4배)

export const STORAGE_VERSION = 2;

export type CategoryFilter = '전체' | CaseCategory;
export const CATEGORY_FILTERS: readonly CategoryFilter[] = [
  '전체',
  '민법총칙',
  '채권총론',
  '채권각론',
];

export type PlayMode = 'continue' | 'review_due' | 'wrong_only';

export type GamePhase = 'playing' | 'resolved' | 'summary';

export type ReviewTier = 'perfect' | 'normal' | 'weak' | 'intensive';

export type HintUnlockStatus =
  | 'unlocked'
  | 'already_unlocked'
  | 'locked_previous_stage'
  | 'invalid_stage'
  | 'not_playing';

export interface GameConfig {
  readonly baseQuestionScore: number;
  readonly wrongAnswerPenalty: number;
  readonly minQuestionScore: number;
}

export interface ReviewRecord {
  readonly nextReviewAt: number;
  readonly wrongCount: number;
  readonly hintUsedCount: number;
  readonly lastWrongAttempts: number;
  readonly lastHintsUsed: number;
  readonly streak: number;
  readonly lastSolvedAt: number | null;
}

export interface LearningStatusCounts {
  readonly perfect: number;
  readonly normal: number;
  readonly weak: number;
}

export interface PersistedProgress {
  readonly version: number;
  readonly totalScore: number;
  readonly totalHintsUsed: number;
  readonly solvedCaseIds: readonly string[];
  readonly wrongCaseIds: readonly string[];
  readonly reviewByCaseId: Readonly<Record<string, ReviewRecord>>;
}

export interface CaseProgress {
  readonly caseId: string;
  readonly wrongAttempts: number;
  readonly triedWrongChoiceIds: readonly ChoiceId[];
  readonly unlockedHintStages: readonly (1 | 2 | 3)[];
  readonly earnedScore: number;
  readonly solved: boolean;
}

export interface GameState {
  readonly config: GameConfig;
  readonly allCases: readonly CivilCase[];
  readonly queueCaseIds: readonly string[];
  readonly currentIndex: number;
  readonly phase: GamePhase;
  readonly isReviewMode: boolean;
  readonly categoryFilter: CategoryFilter;
  readonly playMode: PlayMode;
  readonly totalScore: number;
  readonly totalHintsUsed: number;
  readonly currentCasePotentialScore: number;
  readonly lastFeedback: string | null;
  readonly solvedCaseIds: readonly string[];
  readonly wrongCaseIds: readonly string[];
  readonly reviewByCaseId: Readonly<Record<string, ReviewRecord>>;
  readonly progressByCaseId: Readonly<Record<string, CaseProgress>>;
}

export interface AnswerResult {
  readonly state: GameState;
  readonly outcome: 'correct' | 'wrong' | 'ignored';
  readonly scoreDelta: number;
}

export interface HintUnlockResult {
  readonly state: GameState;
  readonly status: HintUnlockStatus;
  readonly hint: HintStage | null;
}

export interface CaseValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export const FORBIDDEN_PROMPT_LEGAL_PATTERNS: readonly RegExp[] = [
  /제\s*\d+\s*조/,
  /민법/,
  /착오/,
  /중대한\s*과실/,
  /중과실/,
  /비진의/,
  /통정허위/,
  /허위표시/,
  /의사표시/,
  /법률행위/,
  /무권대리/,
  /표현대리/,
  /철회권/,
  /추인/,
  /소멸시효/,
  /시효중단/,
  /재판상/,
  /동시이행/,
  /항변권/,
  /이행제공/,
  /이행지체/,
  /채권자지체/,
  /위험부담/,
  /채권양도/,
  /대항요건/,
  /담보책임/,
  /필요비/,
  /사용자책임/,
  /표의자/,
  /선의/,
  /악의/,
  /취소/,
  /유효/,
  /무효/,
];

export function sanitizeNonNegativeInt(value: number, fallback: number): number {
  const safeFallback =
    Number.isFinite(fallback) && fallback >= 0 ? Math.floor(fallback) : 0;
  if (!Number.isFinite(value)) {
    return safeFallback;
  }
  return Math.max(0, Math.floor(value));
}

export function normalizeConfig(partial?: Partial<GameConfig>): GameConfig {
  const baseQuestionScore = sanitizeNonNegativeInt(
    partial?.baseQuestionScore ?? DEFAULT_BASE_QUESTION_SCORE,
    DEFAULT_BASE_QUESTION_SCORE,
  );
  const wrongAnswerPenalty = sanitizeNonNegativeInt(
    partial?.wrongAnswerPenalty ?? DEFAULT_WRONG_ANSWER_PENALTY,
    DEFAULT_WRONG_ANSWER_PENALTY,
  );
  const rawMinScore = sanitizeNonNegativeInt(
    partial?.minQuestionScore ?? DEFAULT_MIN_QUESTION_SCORE,
    DEFAULT_MIN_QUESTION_SCORE,
  );
  const minQuestionScore = Math.min(rawMinScore, baseQuestionScore);

  return {
    baseQuestionScore,
    wrongAnswerPenalty,
    minQuestionScore,
  };
}

export function createEmptyPersistedProgress(): PersistedProgress {
  return {
    version: STORAGE_VERSION,
    totalScore: 0,
    totalHintsUsed: 0,
    solvedCaseIds: [],
    wrongCaseIds: [],
    reviewByCaseId: {},
  };
}

export function extractPersistedProgress(state: GameState): PersistedProgress {
  return {
    version: STORAGE_VERSION,
    totalScore: sanitizeNonNegativeInt(state.totalScore, 0),
    totalHintsUsed: sanitizeNonNegativeInt(state.totalHintsUsed, 0),
    solvedCaseIds: [...state.solvedCaseIds],
    wrongCaseIds: [...state.wrongCaseIds],
    reviewByCaseId: { ...state.reviewByCaseId },
  };
}

export function getReviewTier(record: ReviewRecord): ReviewTier {
  if (record.lastWrongAttempts >= 1) {
    return 'intensive';
  }
  if (record.lastHintsUsed >= 2) {
    return 'weak';
  }
  if (record.lastHintsUsed === 1) {
    return 'normal';
  }
  if (record.streak >= 1) {
    return 'perfect';
  }
  if (record.wrongCount >= 1) {
    return 'intensive';
  }
  if (record.hintUsedCount >= 2) {
    return 'weak';
  }
  if (record.hintUsedCount === 1) {
    return 'normal';
  }
  return 'perfect';
}

export function getLearningStatusCounts(
  reviewByCaseId: Readonly<Record<string, ReviewRecord>>,
): LearningStatusCounts {
  let perfect = 0;
  let normal = 0;
  let weak = 0;

  for (const record of Object.values(reviewByCaseId)) {
    const tier = getReviewTier(record);
    if (tier === 'perfect') {
      perfect += 1;
    } else if (tier === 'normal') {
      normal += 1;
    } else {
      weak += 1;
    }
  }

  return { perfect, normal, weak };
}

export function calculateNextReview(
  prev: ReviewRecord | undefined,
  outcome: { readonly wrongAttempts: number; readonly hintsUsed: number },
  now: number,
): ReviewRecord {
  const safeNow = sanitizeNonNegativeInt(now, 0);
  const prevWrongCount = sanitizeNonNegativeInt(prev?.wrongCount ?? 0, 0);
  const prevHintUsedCount = Math.min(
    MAX_HINTS_PER_CASE,
    sanitizeNonNegativeInt(prev?.hintUsedCount ?? 0, 0),
  );
  const prevStreak = sanitizeNonNegativeInt(prev?.streak ?? 0, 0);

  const wrongAttempts = sanitizeNonNegativeInt(outcome.wrongAttempts, 0);
  const hintsUsed = Math.min(
    MAX_HINTS_PER_CASE,
    sanitizeNonNegativeInt(outcome.hintsUsed, 0),
  );
  const nextHintUsedCount = Math.min(
    MAX_HINTS_PER_CASE,
    Math.max(prevHintUsedCount, hintsUsed),
  );

  // 1) 오답 1회 이상 -> 10분 (집중 복습)
  if (wrongAttempts >= 1) {
    return {
      nextReviewAt: safeNow + REVIEW_INTERVAL_WRONG_MS,
      wrongCount: prevWrongCount + wrongAttempts,
      hintUsedCount: nextHintUsedCount,
      lastWrongAttempts: wrongAttempts,
      lastHintsUsed: hintsUsed,
      streak: 0,
      lastSolvedAt: safeNow,
    };
  }

  // 2) 첫 시도 + 힌트 2~3단계 사용 -> 1일 (취약 쟁점)
  if (hintsUsed >= 2) {
    return {
      nextReviewAt: safeNow + REVIEW_INTERVAL_HINT_MULTI_MS,
      wrongCount: prevWrongCount,
      hintUsedCount: nextHintUsedCount,
      lastWrongAttempts: 0,
      lastHintsUsed: hintsUsed,
      streak: 0,
      lastSolvedAt: safeNow,
    };
  }

  // 3) 첫 시도 + 힌트 1단계만 사용 -> 2일 (보통)
  if (hintsUsed === 1) {
    return {
      nextReviewAt: safeNow + REVIEW_INTERVAL_HINT_ONE_MS,
      wrongCount: prevWrongCount,
      hintUsedCount: nextHintUsedCount,
      lastWrongAttempts: 0,
      lastHintsUsed: 1,
      streak: 0,
      lastSolvedAt: safeNow,
    };
  }

  // 4) 첫 시도 + 무힌트 정답 -> 5일 × 연속 횟수 (최대 4배)
  const nextStreak = prevStreak + 1;
  const multiplier = Math.min(nextStreak, 4);
  return {
    nextReviewAt: safeNow + REVIEW_INTERVAL_CLEAN_MS * multiplier,
    wrongCount: prevWrongCount,
    hintUsedCount: prevHintUsedCount,
    lastWrongAttempts: 0,
    lastHintsUsed: 0,
    streak: nextStreak,
    lastSolvedAt: safeNow,
  };
}

export function filterCasesByCategory(
  cases: readonly CivilCase[],
  category: CategoryFilter,
): readonly CivilCase[] {
  if (category === '전체') {
    return cases;
  }
  return cases.filter((item) => item.category === category);
}

export function getDueReviewCases(
  allCases: readonly CivilCase[],
  reviewByCaseId: Readonly<Record<string, ReviewRecord>>,
  now: number,
  category: CategoryFilter = '전체',
): readonly CivilCase[] {
  const safeNow = sanitizeNonNegativeInt(now, 0);
  const scoped = filterCasesByCategory(allCases, category);

  return scoped
    .filter((item) => {
      const record = reviewByCaseId[item.id];
      return (
        record !== undefined &&
        Number.isFinite(record.nextReviewAt) &&
        record.nextReviewAt <= safeNow
      );
    })
    .sort((a, b) => {
      const aRec = reviewByCaseId[a.id];
      const bRec = reviewByCaseId[b.id];
      const wrongDiff = (bRec?.wrongCount ?? 0) - (aRec?.wrongCount ?? 0);
      if (wrongDiff !== 0) {
        return wrongDiff;
      }
      const hintDiff = (bRec?.hintUsedCount ?? 0) - (aRec?.hintUsedCount ?? 0);
      if (hintDiff !== 0) {
        return hintDiff;
      }
      return (aRec?.nextReviewAt ?? 0) - (bRec?.nextReviewAt ?? 0);
    });
}

export function getPersistedWrongCases(
  allCases: readonly CivilCase[],
  wrongCaseIds: readonly string[],
  category: CategoryFilter = '전체',
): readonly CivilCase[] {
  const wrongSet = new Set(wrongCaseIds);
  return filterCasesByCategory(allCases, category).filter((item) =>
    wrongSet.has(item.id),
  );
}

export function validateCivilCases(cases: readonly CivilCase[]): CaseValidationResult {
  const errors: string[] = [];

  if (cases.length === 0) {
    return { valid: false, errors: ['사건 데이터가 비어 있습니다.'] };
  }

  const seenIds = new Set<string>();
  const seenNumbers = new Set<string>();
  const expectedChoiceIds: readonly ChoiceId[] = ['A', 'B', 'C', 'D'];
  const validCategories = new Set<CaseCategory>(['민법총칙', '채권총론', '채권각론']);

  for (const [index, item] of cases.entries()) {
    const label = `cases[${index}] (${item.id || 'no-id'})`;

    if (!item.id.trim()) {
      errors.push(`${label}: id가 비어 있습니다.`);
    } else if (seenIds.has(item.id)) {
      errors.push(`${label}: 중복된 id "${item.id}"가 있습니다.`);
    } else {
      seenIds.add(item.id);
    }

    if (!/^No\.\s\d{3}$/.test(item.caseNumber)) {
      errors.push(`${label}: caseNumber 형식("No. 001")이 올바르지 않습니다.`);
    } else if (seenNumbers.has(item.caseNumber)) {
      errors.push(`${label}: 중복된 caseNumber "${item.caseNumber}"가 있습니다.`);
    } else {
      seenNumbers.add(item.caseNumber);
    }

    if (!validCategories.has(item.category)) {
      errors.push(`${label}: category("${String(item.category)}")가 유효하지 않습니다.`);
    }

    if (!item.title.trim()) errors.push(`${label}: title이 비어 있습니다.`);
    if (!item.imageScene.trim()) errors.push(`${label}: imageScene이 비어 있습니다.`);
    if (!item.situation.trim()) errors.push(`${label}: situation이 비어 있습니다.`);
    if (!item.question.trim()) errors.push(`${label}: question이 비어 있습니다.`);

    if (item.choices.length !== 4) {
      errors.push(`${label}: 객관식 보기는 정확히 4개여야 합니다.`);
    } else {
      const choiceIds = item.choices.map((choice) => choice.id);
      for (const expectedId of expectedChoiceIds) {
        if (!choiceIds.includes(expectedId)) {
          errors.push(`${label}: 보기 ${expectedId}가 누락되었습니다.`);
        }
      }
      for (const choice of item.choices) {
        if (!choice.text.trim()) {
          errors.push(`${label}: 보기 ${choice.id} 텍스트가 비어 있습니다.`);
        }
      }
      if (!choiceIds.includes(item.correctChoiceId)) {
        errors.push(`${label}: correctChoiceId("${item.correctChoiceId}")가 보기에 없습니다.`);
      }
    }

    if (item.hints.length !== 3) {
      errors.push(`${label}: 힌트는 정확히 3단계여야 합니다.`);
    } else {
      item.hints.forEach((hint, hintIdx) => {
        const expectedStage = hintIdx + 1;
        if (hint.stage !== expectedStage) {
          errors.push(`${label}: 힌트 stage 순서가 올바르지 않습니다(기대: ${expectedStage}).`);
        }
        if (!Number.isFinite(hint.cost) || hint.cost < 0 || !Number.isInteger(hint.cost)) {
          errors.push(`${label}: 힌트 ${hint.stage}단계 cost가 유효한 정수가 아닙니다.`);
        }
        if (!hint.label.trim() || !hint.text.trim()) {
          errors.push(`${label}: 힌트 ${hint.stage}단계 내용이 비어 있습니다.`);
        }
      });
    }

    if (
      !item.resolution.article.trim() ||
      !item.resolution.definition.trim() ||
      !item.resolution.explanation.trim() ||
      !item.resolution.examTrap.trim()
    ) {
      errors.push(`${label}: 종결 카드(resolution) 필수 항목이 비어 있습니다.`);
    }

    const everydayTexts = [
      { field: 'title', value: item.title },
      { field: 'imageScene', value: item.imageScene },
      { field: 'situation', value: item.situation },
      { field: 'question', value: item.question },
      ...item.choices.map((choice) => ({
        field: `choices.${choice.id}`,
        value: choice.text,
      })),
    ];

    for (const entry of everydayTexts) {
      for (const pattern of FORBIDDEN_PROMPT_LEGAL_PATTERNS) {
        if (pattern.test(entry.value)) {
          errors.push(
            `${label}: ${entry.field}에 법률 용어 또는 조문 번호(${pattern.source})가 포함되어 있습니다.`,
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function createEmptyProgressMap(
  queueCaseIds: readonly string[],
): Record<string, CaseProgress> {
  const map: Record<string, CaseProgress> = {};
  for (const caseId of queueCaseIds) {
    map[caseId] = {
      caseId,
      wrongAttempts: 0,
      triedWrongChoiceIds: [],
      unlockedHintStages: [],
      earnedScore: 0,
      solved: false,
    };
  }
  return map;
}

export function createInitialGameState(
  allCases: readonly CivilCase[],
  partialConfig?: Partial<GameConfig>,
  options?: {
    readonly queueCaseIds?: readonly string[];
    readonly isReviewMode?: boolean;
    readonly categoryFilter?: CategoryFilter;
    readonly playMode?: PlayMode;
    readonly persisted?: PersistedProgress;
  },
): GameState {
  const config = normalizeConfig(partialConfig);
  const validCaseIds = new Set(allCases.map((c) => c.id));
  const requestedIds = options?.queueCaseIds
    ? options.queueCaseIds.filter((id) => validCaseIds.has(id))
    : allCases.map((c) => c.id);

  const queueCaseIds = requestedIds;
  const phase: GamePhase = queueCaseIds.length === 0 ? 'summary' : 'playing';
  const persisted = options?.persisted;

  return {
    config,
    allCases,
    queueCaseIds,
    currentIndex: 0,
    phase,
    isReviewMode: options?.isReviewMode ?? false,
    categoryFilter: options?.categoryFilter ?? '전체',
    playMode: options?.playMode ?? 'continue',
    totalScore: persisted ? sanitizeNonNegativeInt(persisted.totalScore, 0) : 0,
    totalHintsUsed: persisted
      ? sanitizeNonNegativeInt(persisted.totalHintsUsed, 0)
      : 0,
    currentCasePotentialScore: config.baseQuestionScore,
    lastFeedback: null,
    solvedCaseIds: persisted ? [...persisted.solvedCaseIds] : [],
    wrongCaseIds: persisted ? [...persisted.wrongCaseIds] : [],
    reviewByCaseId: persisted ? { ...persisted.reviewByCaseId } : {},
    progressByCaseId: createEmptyProgressMap(queueCaseIds),
  };
}

export function buildSessionFromProgress(
  allCases: readonly CivilCase[],
  persisted: PersistedProgress,
  options: {
    readonly category: CategoryFilter;
    readonly mode: PlayMode;
    readonly now: number;
  },
  partialConfig?: Partial<GameConfig>,
): GameState {
  const scopedCases = filterCasesByCategory(allCases, options.category);
  const solvedSet = new Set(persisted.solvedCaseIds);

  let queueCaseIds: string[];
  if (options.mode === 'review_due') {
    queueCaseIds = getDueReviewCases(
      allCases,
      persisted.reviewByCaseId,
      options.now,
      options.category,
    ).map((item) => item.id);
  } else if (options.mode === 'wrong_only') {
    queueCaseIds = getPersistedWrongCases(
      allCases,
      persisted.wrongCaseIds,
      options.category,
    ).map((item) => item.id);
  } else {
    const unsolved = scopedCases
      .filter((item) => !solvedSet.has(item.id))
      .map((item) => item.id);
    queueCaseIds =
      unsolved.length > 0 ? unsolved : scopedCases.map((item) => item.id);
  }

  return createInitialGameState(allCases, partialConfig, {
    queueCaseIds,
    isReviewMode: options.mode !== 'continue',
    categoryFilter: options.category,
    playMode: options.mode,
    persisted,
  });
}

export function getCurrentCase(state: GameState): CivilCase | null {
  if (state.phase === 'summary') {
    return null;
  }
  const caseId = state.queueCaseIds[state.currentIndex];
  if (!caseId) {
    return null;
  }
  return state.allCases.find((item) => item.id === caseId) ?? null;
}

export function getCurrentProgress(state: GameState): CaseProgress | null {
  const currentCase = getCurrentCase(state);
  if (!currentCase) {
    return null;
  }
  return state.progressByCaseId[currentCase.id] ?? null;
}

export function submitAnswer(
  state: GameState,
  choiceId: ChoiceId,
  now: number = Date.now(),
): AnswerResult {
  if (state.phase !== 'playing') {
    return { state, outcome: 'ignored', scoreDelta: 0 };
  }

  const currentCase = getCurrentCase(state);
  const progress = getCurrentProgress(state);
  if (!currentCase || !progress) {
    return { state, outcome: 'ignored', scoreDelta: 0 };
  }

  const isValidChoice = currentCase.choices.some((choice) => choice.id === choiceId);
  if (!isValidChoice) {
    return { state, outcome: 'ignored', scoreDelta: 0 };
  }

  if (choiceId === currentCase.correctChoiceId) {
    const earnedScore = sanitizeNonNegativeInt(
      Math.max(state.config.minQuestionScore, state.currentCasePotentialScore),
      state.config.minQuestionScore,
    );
    const nextTotalScore = sanitizeNonNegativeInt(state.totalScore + earnedScore, state.totalScore);

    const nextProgress: CaseProgress = {
      ...progress,
      earnedScore,
      solved: true,
    };

    const nextSolvedCaseIds = state.solvedCaseIds.includes(currentCase.id)
      ? state.solvedCaseIds
      : [...state.solvedCaseIds, currentCase.id];

    const nextWrongCaseIds =
      progress.wrongAttempts === 0
        ? state.wrongCaseIds.filter((id) => id !== currentCase.id)
        : state.wrongCaseIds.includes(currentCase.id)
          ? state.wrongCaseIds
          : [...state.wrongCaseIds, currentCase.id];

    const nextReviewRecord = calculateNextReview(
      state.reviewByCaseId[currentCase.id],
      {
        wrongAttempts: progress.wrongAttempts,
        hintsUsed: progress.unlockedHintStages.length,
      },
      now,
    );

    const nextState: GameState = {
      ...state,
      phase: 'resolved',
      totalScore: nextTotalScore,
      lastFeedback: null,
      solvedCaseIds: nextSolvedCaseIds,
      wrongCaseIds: nextWrongCaseIds,
      reviewByCaseId: {
        ...state.reviewByCaseId,
        [currentCase.id]: nextReviewRecord,
      },
      progressByCaseId: {
        ...state.progressByCaseId,
        [currentCase.id]: nextProgress,
      },
    };

    return {
      state: nextState,
      outcome: 'correct',
      scoreDelta: earnedScore,
    };
  }

  const currentPotential = sanitizeNonNegativeInt(
    state.currentCasePotentialScore,
    state.config.baseQuestionScore,
  );
  const nextPotential = Math.max(
    state.config.minQuestionScore,
    currentPotential - state.config.wrongAnswerPenalty,
  );
  const actualDeduction = Math.max(0, currentPotential - nextPotential);

  const nextTriedWrongIds = progress.triedWrongChoiceIds.includes(choiceId)
    ? progress.triedWrongChoiceIds
    : [...progress.triedWrongChoiceIds, choiceId];

  const nextProgress: CaseProgress = {
    ...progress,
    wrongAttempts: sanitizeNonNegativeInt(progress.wrongAttempts + 1, 1),
    triedWrongChoiceIds: nextTriedWrongIds,
  };

  const nextWrongCaseIds = state.wrongCaseIds.includes(currentCase.id)
    ? state.wrongCaseIds
    : [...state.wrongCaseIds, currentCase.id];

  const feedback =
    actualDeduction > 0
      ? `오답입니다. 예상 획득 점수가 ${actualDeduction}점 차감되었습니다(최소 ${state.config.minQuestionScore}점 보장). 다시 추리해 보세요.`
      : `오답입니다. 최소 보장 점수(${state.config.minQuestionScore}점)에 도달해 추가 차감은 없습니다. 다시 추리해 보세요.`;

  const nextState: GameState = {
    ...state,
    currentCasePotentialScore: nextPotential,
    lastFeedback: feedback,
    wrongCaseIds: nextWrongCaseIds,
    progressByCaseId: {
      ...state.progressByCaseId,
      [currentCase.id]: nextProgress,
    },
  };

  return {
    state: nextState,
    outcome: 'wrong',
    scoreDelta: actualDeduction === 0 ? 0 : -actualDeduction,
  };
}

export function unlockHint(state: GameState, stage: 1 | 2 | 3): HintUnlockResult {
  if (state.phase !== 'playing') {
    return { state, status: 'not_playing', hint: null };
  }

  const currentCase = getCurrentCase(state);
  const progress = getCurrentProgress(state);
  if (!currentCase || !progress) {
    return { state, status: 'not_playing', hint: null };
  }

  const hint = currentCase.hints.find((item) => item.stage === stage) ?? null;
  if (!hint) {
    return { state, status: 'invalid_stage', hint: null };
  }

  if (progress.unlockedHintStages.includes(stage)) {
    return { state, status: 'already_unlocked', hint };
  }

  if (stage > 1 && !progress.unlockedHintStages.includes((stage - 1) as 1 | 2)) {
    return { state, status: 'locked_previous_stage', hint: null };
  }

  const nextHintsUsed = sanitizeNonNegativeInt(state.totalHintsUsed + 1, state.totalHintsUsed);
  const nextUnlockedStages = [...progress.unlockedHintStages, stage].sort(
    (a, b) => a - b,
  ) as (1 | 2 | 3)[];

  const nextState: GameState = {
    ...state,
    totalHintsUsed: nextHintsUsed,
    progressByCaseId: {
      ...state.progressByCaseId,
      [currentCase.id]: {
        ...progress,
        unlockedHintStages: nextUnlockedStages,
      },
    },
  };

  return {
    state: nextState,
    status: 'unlocked',
    hint,
  };
}

export function advanceToNextCase(state: GameState): GameState {
  if (state.phase !== 'resolved') {
    return state;
  }

  const nextIndex = state.currentIndex + 1;
  if (nextIndex >= state.queueCaseIds.length) {
    return {
      ...state,
      phase: 'summary',
      lastFeedback: null,
    };
  }

  return {
    ...state,
    currentIndex: nextIndex,
    phase: 'playing',
    currentCasePotentialScore: state.config.baseQuestionScore,
    lastFeedback: null,
  };
}

export function getWrongCasesForReview(state: GameState): readonly CivilCase[] {
  return state.queueCaseIds
    .filter((caseId) => {
      const progress = state.progressByCaseId[caseId];
      return progress !== undefined && progress.wrongAttempts > 0;
    })
    .map((caseId) => state.allCases.find((item) => item.id === caseId))
    .filter((item): item is CivilCase => item !== undefined);
}

export function restartWrongCasesOnly(state: GameState): GameState {
  const wrongCases = getWrongCasesForReview(state);
  if (wrongCases.length === 0) {
    return state;
  }
  return createInitialGameState(state.allCases, state.config, {
    queueCaseIds: wrongCases.map((item) => item.id),
    isReviewMode: true,
    categoryFilter: state.categoryFilter,
    playMode: 'wrong_only',
  });
}

export function restartFromBeginning(state: GameState): GameState {
  const scoped = filterCasesByCategory(state.allCases, state.categoryFilter);
  return createInitialGameState(state.allCases, state.config, {
    queueCaseIds: scoped.map((item) => item.id),
    isReviewMode: false,
    categoryFilter: state.categoryFilter,
    playMode: 'continue',
  });
}
