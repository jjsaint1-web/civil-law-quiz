import type { ChoiceId, CivilCase, HintStage } from '../data/civilCases';

export const DEFAULT_INITIAL_COINS = 6;
export const DEFAULT_BASE_QUESTION_SCORE = 100;
export const DEFAULT_WRONG_ANSWER_PENALTY = 30;
export const DEFAULT_MIN_QUESTION_SCORE = 20;

export type GamePhase = 'playing' | 'resolved' | 'summary';

export type HintUnlockStatus =
  | 'unlocked'
  | 'already_unlocked'
  | 'insufficient_coins'
  | 'locked_previous_stage'
  | 'invalid_stage'
  | 'not_playing';

export interface GameConfig {
  readonly initialCoins: number;
  readonly baseQuestionScore: number;
  readonly wrongAnswerPenalty: number;
  readonly minQuestionScore: number;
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
  readonly totalScore: number;
  readonly hintCoins: number;
  readonly totalHintsUsed: number;
  readonly currentCasePotentialScore: number;
  readonly lastFeedback: string | null;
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
  /의사표시/,
  /법률행위/,
  /무권대리/,
  /철회권/,
  /추인/,
  /소멸시효/,
  /시효중단/,
  /재판상/,
  /동시이행/,
  /항변권/,
  /이행제공/,
  /이행지체/,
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
  const initialCoins = sanitizeNonNegativeInt(
    partial?.initialCoins ?? DEFAULT_INITIAL_COINS,
    DEFAULT_INITIAL_COINS,
  );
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
    initialCoins,
    baseQuestionScore,
    wrongAnswerPenalty,
    minQuestionScore,
  };
}

export function validateCivilCases(cases: readonly CivilCase[]): CaseValidationResult {
  const errors: string[] = [];

  if (cases.length === 0) {
    return { valid: false, errors: ['사건 데이터가 비어 있습니다.'] };
  }

  const seenIds = new Set<string>();
  const seenNumbers = new Set<string>();
  const expectedChoiceIds: readonly ChoiceId[] = ['A', 'B', 'C', 'D'];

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
  },
): GameState {
  const config = normalizeConfig(partialConfig);
  const validCaseIds = new Set(allCases.map((c) => c.id));
  const requestedIds = options?.queueCaseIds
    ? options.queueCaseIds.filter((id) => validCaseIds.has(id))
    : allCases.map((c) => c.id);

  const queueCaseIds = requestedIds;
  const phase: GamePhase = queueCaseIds.length === 0 ? 'summary' : 'playing';

  return {
    config,
    allCases,
    queueCaseIds,
    currentIndex: 0,
    phase,
    isReviewMode: options?.isReviewMode ?? false,
    totalScore: 0,
    hintCoins: config.initialCoins,
    totalHintsUsed: 0,
    currentCasePotentialScore: config.baseQuestionScore,
    lastFeedback: null,
    progressByCaseId: createEmptyProgressMap(queueCaseIds),
  };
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

export function submitAnswer(state: GameState, choiceId: ChoiceId): AnswerResult {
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

    const nextState: GameState = {
      ...state,
      phase: 'resolved',
      totalScore: nextTotalScore,
      lastFeedback: null,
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

  const feedback =
    actualDeduction > 0
      ? `오답입니다. 예상 획득 점수가 ${actualDeduction}점 차감되었습니다(최소 ${state.config.minQuestionScore}점 보장). 다시 추리해 보세요.`
      : `오답입니다. 최소 보장 점수(${state.config.minQuestionScore}점)에 도달해 추가 차감은 없습니다. 다시 추리해 보세요.`;

  const nextState: GameState = {
    ...state,
    currentCasePotentialScore: nextPotential,
    lastFeedback: feedback,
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

  const safeCoins = sanitizeNonNegativeInt(state.hintCoins, 0);
  const safeCost = sanitizeNonNegativeInt(hint.cost, 1);

  if (safeCoins < safeCost) {
    return { state, status: 'insufficient_coins', hint: null };
  }

  const nextCoins = sanitizeNonNegativeInt(safeCoins - safeCost, 0);
  const nextHintsUsed = sanitizeNonNegativeInt(state.totalHintsUsed + 1, state.totalHintsUsed);
  const nextUnlockedStages = [...progress.unlockedHintStages, stage].sort(
    (a, b) => a - b,
  ) as (1 | 2 | 3)[];

  const nextState: GameState = {
    ...state,
    hintCoins: nextCoins,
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
  });
}

export function restartFromBeginning(state: GameState): GameState {
  return createInitialGameState(state.allCases, state.config, {
    queueCaseIds: state.allCases.map((item) => item.id),
    isReviewMode: false,
  });
}
