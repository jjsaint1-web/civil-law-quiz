import type { CivilCase } from '../data/civilCases';
import {
  createEmptyPersistedProgress,
  normalizeConfig,
  sanitizeNonNegativeInt,
  STORAGE_VERSION,
  type GameConfig,
  type PersistedProgress,
  type ReviewRecord,
} from './gameEngine';

export const STORAGE_KEY = `civil-law-quiz:progress:v${STORAGE_VERSION}`;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeStringIdList(
  raw: unknown,
  validCaseIds: ReadonlySet<string>,
): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && validCaseIds.has(entry) && !seen.has(entry)) {
      seen.add(entry);
      result.push(entry);
    }
  }
  return result;
}

function sanitizeReviewMap(
  raw: unknown,
  validCaseIds: ReadonlySet<string>,
): Record<string, ReviewRecord> {
  if (!isPlainObject(raw)) {
    return {};
  }
  const result: Record<string, ReviewRecord> = {};
  for (const [caseId, value] of Object.entries(raw)) {
    if (!validCaseIds.has(caseId) || !isPlainObject(value)) {
      continue;
    }
    const nextReviewAt = value.nextReviewAt;
    if (typeof nextReviewAt !== 'number' || !Number.isFinite(nextReviewAt) || nextReviewAt < 0) {
      continue;
    }
    const wrongCount =
      typeof value.wrongCount === 'number'
        ? sanitizeNonNegativeInt(value.wrongCount, 0)
        : 0;
    const streak =
      typeof value.streak === 'number'
        ? sanitizeNonNegativeInt(value.streak, 0)
        : 0;
    const lastSolvedAt =
      typeof value.lastSolvedAt === 'number' &&
      Number.isFinite(value.lastSolvedAt) &&
      value.lastSolvedAt >= 0
        ? Math.floor(value.lastSolvedAt)
        : null;

    result[caseId] = {
      nextReviewAt: Math.floor(nextReviewAt),
      wrongCount,
      streak,
      lastSolvedAt,
    };
  }
  return result;
}

export function sanitizePersistedProgress(
  raw: unknown,
  allCases: readonly CivilCase[],
  partialConfig?: Partial<GameConfig>,
): PersistedProgress {
  const fallback = createEmptyPersistedProgress(partialConfig);
  if (!isPlainObject(raw)) {
    return fallback;
  }

  if (raw.version !== STORAGE_VERSION) {
    return fallback;
  }

  const config = normalizeConfig(partialConfig);
  const validCaseIds = new Set(allCases.map((item) => item.id));

  const totalScore =
    typeof raw.totalScore === 'number' ? sanitizeNonNegativeInt(raw.totalScore, 0) : 0;
  const hintCoins =
    typeof raw.hintCoins === 'number'
      ? sanitizeNonNegativeInt(raw.hintCoins, config.initialCoins)
      : config.initialCoins;
  const totalHintsUsed =
    typeof raw.totalHintsUsed === 'number'
      ? sanitizeNonNegativeInt(raw.totalHintsUsed, 0)
      : 0;

  return {
    version: STORAGE_VERSION,
    totalScore,
    hintCoins,
    totalHintsUsed,
    solvedCaseIds: sanitizeStringIdList(raw.solvedCaseIds, validCaseIds),
    wrongCaseIds: sanitizeStringIdList(raw.wrongCaseIds, validCaseIds),
    reviewByCaseId: sanitizeReviewMap(raw.reviewByCaseId, validCaseIds),
  };
}

export function loadProgress(
  allCases: readonly CivilCase[],
  storage: StorageLike | null = getDefaultStorage(),
  partialConfig?: Partial<GameConfig>,
): PersistedProgress {
  const fallback = createEmptyPersistedProgress(partialConfig);
  if (!storage) {
    return fallback;
  }
  try {
    const rawText = storage.getItem(STORAGE_KEY);
    if (!rawText) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(rawText);
    return sanitizePersistedProgress(parsed, allCases, partialConfig);
  } catch {
    return fallback;
  }
}

export function saveProgress(
  progress: PersistedProgress,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function clearProgress(
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
