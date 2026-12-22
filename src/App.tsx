import { useEffect, useState } from 'react';
import { CIVIL_CASES, type ChoiceId } from './data/civilCases';
import {
  advanceToNextCase,
  buildSessionFromProgress,
  CATEGORY_FILTERS,
  createEmptyPersistedProgress,
  extractPersistedProgress,
  getCurrentCase,
  getCurrentProgress,
  getDueReviewCases,
  getPersistedWrongCases,
  getWrongCasesForReview,
  restartFromBeginning,
  restartWrongCasesOnly,
  submitAnswer,
  unlockHint,
  type CategoryFilter,
  type GameState,
  type PlayMode,
} from './engine/gameEngine';
import { clearProgress, loadProgress, saveProgress } from './engine/storage';

const COVER_IMAGE_PATH = './assets/cases/cover.png';

function resolveAssetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = path.replace(/^\.?\//, '');
  return `${normalizedBase}${cleanPath}`;
}

function formatReviewInterval(nextReviewAt: number, now: number): string {
  const diffMs = Math.max(0, nextReviewAt - now);
  const diffMin = Math.round(diffMs / (60 * 1000));
  if (diffMin < 60) {
    return `${Math.max(1, diffMin)}분 뒤 복습 예정`;
  }
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours}시간 뒤 복습 예정`;
  }
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays}일 뒤 복습 예정`;
}

export default function App() {
  const [gameState, setGameState] = useState<GameState>(() => {
    const restored = loadProgress(CIVIL_CASES);
    return buildSessionFromProgress(CIVIL_CASES, restored, {
      category: '전체',
      mode: 'continue',
      now: Date.now(),
    });
  });
  const [isHintModalOpen, setIsHintModalOpen] = useState(false);
  const [hintNotice, setHintNotice] = useState<string | null>(null);
  const [failedImageCaseIds, setFailedImageCaseIds] = useState<Record<string, boolean>>({});
  const [loadedImageSrcs, setLoadedImageSrcs] = useState<Record<string, boolean>>({});
  const [coverFailed, setCoverFailed] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  const coverSrc = resolveAssetUrl(COVER_IMAGE_PATH);

  useEffect(() => {
    saveProgress(extractPersistedProgress(gameState));
  }, [gameState]);

  // Preload cover + current + next 2 case images for instant transitions
  useEffect(() => {
    const urlsToPreload: string[] = [coverSrc];
    const startIdx = Math.max(0, gameState.currentIndex);
    const upcomingIds = gameState.queueCaseIds.slice(startIdx, startIdx + 3);

    for (const id of upcomingIds) {
      const item = gameState.allCases.find((c) => c.id === id);
      if (item?.imagePath) {
        urlsToPreload.push(resolveAssetUrl(item.imagePath));
      }
    }

    for (const url of urlsToPreload) {
      const img = new Image();
      img.src = url;
    }
  }, [coverSrc, gameState.allCases, gameState.currentIndex, gameState.queueCaseIds]);

  const now = Date.now();
  const currentCase = getCurrentCase(gameState);
  const currentProgress = getCurrentProgress(gameState);
  const wrongCasesInSession = getWrongCasesForReview(gameState);

  const dueReviewCount = getDueReviewCases(
    CIVIL_CASES,
    gameState.reviewByCaseId,
    now,
    gameState.categoryFilter,
  ).length;
  const persistedWrongCount = getPersistedWrongCases(
    CIVIL_CASES,
    gameState.wrongCaseIds,
    gameState.categoryFilter,
  ).length;

  const resolvedImageSrc =
    currentCase?.imagePath && !failedImageCaseIds[currentCase.id]
      ? resolveAssetUrl(currentCase.imagePath)
      : null;

  const isCurrentImageLoaded = resolvedImageSrc
    ? Boolean(loadedImageSrcs[resolvedImageSrc])
    : false;
  const isCoverLoaded = Boolean(loadedImageSrcs[coverSrc]);

  const handleChangeCategory = (category: CategoryFilter) => {
    setIsHintModalOpen(false);
    setHintNotice(null);
    const snapshot = extractPersistedProgress(gameState);
    const currentNow = Date.now();
    const nextMode: PlayMode =
      gameState.playMode === 'review_due' &&
      getDueReviewCases(CIVIL_CASES, snapshot.reviewByCaseId, currentNow, category).length === 0
        ? 'continue'
        : gameState.playMode === 'wrong_only' &&
            getPersistedWrongCases(CIVIL_CASES, snapshot.wrongCaseIds, category).length === 0
          ? 'continue'
          : gameState.playMode;

    setGameState(
      buildSessionFromProgress(CIVIL_CASES, snapshot, {
        category,
        mode: nextMode,
        now: currentNow,
      }),
    );
  };

  const handleChangeMode = (mode: PlayMode) => {
    setIsHintModalOpen(false);
    setHintNotice(null);
    const snapshot = extractPersistedProgress(gameState);
    setGameState(
      buildSessionFromProgress(CIVIL_CASES, snapshot, {
        category: gameState.categoryFilter,
        mode,
        now: Date.now(),
      }),
    );
  };

  const handleConfirmReset = () => {
    clearProgress();
    setIsResetConfirmOpen(false);
    setIsHintModalOpen(false);
    setHintNotice(null);
    setFailedImageCaseIds({});
    setGameState(
      buildSessionFromProgress(CIVIL_CASES, createEmptyPersistedProgress(), {
        category: '전체',
        mode: 'continue',
        now: Date.now(),
      }),
    );
  };

  const handleSelectChoice = (choiceId: ChoiceId) => {
    const result = submitAnswer(gameState, choiceId, Date.now());
    setGameState(result.state);
    if (result.outcome === 'correct') {
      setIsHintModalOpen(false);
      setHintNotice(null);
    }
  };

  const handleOpenHintModal = () => {
    setHintNotice(null);
    setIsHintModalOpen(true);
  };

  const handleCloseHintModal = () => {
    setIsHintModalOpen(false);
    setHintNotice(null);
  };

  const handleUnlockHint = (stage: 1 | 2 | 3) => {
    const result = unlockHint(gameState, stage);
    setGameState(result.state);

    if (result.status === 'insufficient_coins') {
      setHintNotice('보유한 힌트 코인이 부족합니다.');
    } else if (result.status === 'locked_previous_stage') {
      setHintNotice('이전 단계의 힌트를 먼저 확인해야 합니다.');
    } else {
      setHintNotice(null);
    }
  };

  const handleNextCase = () => {
    setIsHintModalOpen(false);
    setHintNotice(null);
    setGameState((prev) => advanceToNextCase(prev));
  };

  const handleRestartWrongOnly = () => {
    setIsHintModalOpen(false);
    setHintNotice(null);
    setGameState((prev) => {
      if (getWrongCasesForReview(prev).length > 0) {
        return restartWrongCasesOnly(prev);
      }
      return buildSessionFromProgress(CIVIL_CASES, extractPersistedProgress(prev), {
        category: prev.categoryFilter,
        mode: 'wrong_only',
        now: Date.now(),
      });
    });
  };

  const handleRestartAll = () => {
    setIsHintModalOpen(false);
    setHintNotice(null);
    setGameState((prev) => restartFromBeginning(prev));
  };

  const totalQueueCount = gameState.queueCaseIds.length;
  const progressLabel =
    totalQueueCount === 0
      ? '0 / 0'
      : gameState.phase === 'summary'
        ? `${totalQueueCount} / ${totalQueueCount} 완료`
        : `${gameState.currentIndex + 1} / ${totalQueueCount}`;

  const currentReviewRecord = currentCase
    ? gameState.reviewByCaseId[currentCase.id]
    : undefined;

  return (
    <div className="app-shell">
      <div className="mobile-frame">
        <header className="top-bar">
          {!coverFailed && (
            <div className="cover-banner" aria-label="민법 추리 퀴즈 커버">
              <img
                src={coverSrc}
                alt="민법 추리 퀴즈 데스크 일러스트"
                className={`cover-banner-img${isCoverLoaded ? ' cover-banner-img-loaded' : ''}`}
                onLoad={() =>
                  setLoadedImageSrcs((prev) =>
                    prev[coverSrc] ? prev : { ...prev, [coverSrc]: true },
                  )
                }
                onError={() => setCoverFailed(true)}
              />
              <div className="cover-banner-overlay">
                <span className="cover-banner-kicker">CIVIL LAW DEDUCTION CASEBOOK</span>
                <p className="cover-banner-title">공인노무사 1차 민법 사건 파일</p>
              </div>
            </div>
          )}

          <div className="top-bar-row">
            <h1 className="app-title">민법 추리 퀴즈 · 프로토타입</h1>
            <button
              type="button"
              className="btn-compact"
              onClick={() => setIsResetConfirmOpen((open) => !open)}
            >
              진행도 초기화
            </button>
          </div>

          <div className="status-strip">
            <span className="badge">진행 {progressLabel}</span>
            <span className="badge">총점 {gameState.totalScore}점</span>
            <span className="badge">힌트 코인 {gameState.hintCoins}</span>
            <span className="badge badge-subtle">
              누적 완료 {gameState.solvedCaseIds.length}/{CIVIL_CASES.length}
            </span>
          </div>

          {isResetConfirmOpen && (
            <div className="reset-confirm-bar" role="alert">
              <p className="reset-confirm-text">
                저장된 총점, 코인, 복습 기록을 모두 초기화할까요?
              </p>
              <div className="reset-confirm-actions">
                <button
                  type="button"
                  className="btn-compact btn-compact-danger"
                  onClick={handleConfirmReset}
                >
                  초기화 확인
                </button>
                <button
                  type="button"
                  className="btn-compact"
                  onClick={() => setIsResetConfirmOpen(false)}
                >
                  취소
                </button>
              </div>
            </div>
          )}
        </header>

        <nav className="control-bar" aria-label="단원 필터 및 학습 모드">
          <div className="tab-row" role="tablist" aria-label="단원 필터">
            {CATEGORY_FILTERS.map((category) => (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={gameState.categoryFilter === category}
                className={`tab-btn${gameState.categoryFilter === category ? ' tab-btn-active' : ''}`}
                onClick={() => handleChangeCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="mode-row" aria-label="모드 전환">
            <button
              type="button"
              className={`mode-btn${gameState.playMode === 'continue' ? ' mode-btn-active' : ''}`}
              onClick={() => handleChangeMode('continue')}
            >
              이어 풀기
            </button>
            <button
              type="button"
              className={`mode-btn${gameState.playMode === 'review_due' ? ' mode-btn-active' : ''}`}
              disabled={dueReviewCount === 0}
              onClick={() => handleChangeMode('review_due')}
            >
              복습 대기 ({dueReviewCount})
            </button>
            <button
              type="button"
              className={`mode-btn${gameState.playMode === 'wrong_only' ? ' mode-btn-active' : ''}`}
              disabled={persistedWrongCount === 0}
              onClick={() => handleChangeMode('wrong_only')}
            >
              오답 풀기 ({persistedWrongCount})
            </button>
          </div>
        </nav>

        <main className="main-content">
          {gameState.phase === 'summary' ? (
            <section className="panel" aria-label="최종 결과 요약">
              <div className="case-header">
                <span className="badge badge-dark">최종 보고서</span>
                <span className="badge badge-subtle">
                  {gameState.categoryFilter} ·{' '}
                  {gameState.playMode === 'review_due'
                    ? '복습 대기 완료'
                    : gameState.playMode === 'wrong_only'
                      ? '오답 복습 완료'
                      : '사건 풀이 완료'}
                </span>
              </div>
              <h2 className="case-title">사건 추리 결과 요약</h2>

              <div className="summary-stats">
                <div className="stat-box">
                  <div className="stat-label">총점</div>
                  <div className="stat-value">{gameState.totalScore}</div>
                </div>
                <div className="stat-box">
                  <div className="stat-label">힌트 사용</div>
                  <div className="stat-value">{gameState.totalHintsUsed}</div>
                </div>
                <div className="stat-box">
                  <div className="stat-label">틀린 사건</div>
                  <div className="stat-value">{wrongCasesInSession.length}</div>
                </div>
              </div>

              <div style={{ marginTop: 14 }}>
                <p className="resolution-heading">틀린 문제 복습 목록</p>
                {wrongCasesInSession.length === 0 ? (
                  <div className="panel-muted">
                    <p className="resolution-text">
                      이번 회차에서 틀린 문제가 없습니다.
                    </p>
                  </div>
                ) : (
                  <ul className="review-list">
                    {wrongCasesInSession.map((item) => {
                      const attempts =
                        gameState.progressByCaseId[item.id]?.wrongAttempts ?? 0;
                      return (
                        <li key={item.id} className="review-item">
                          <div className="review-item-top">
                            <span className="badge">
                              {item.caseNumber} · {item.category}
                            </span>
                            <span className="badge badge-subtle">오답 {attempts}회</span>
                          </div>
                          <div className="review-item-title">{item.title}</div>
                          <div className="review-item-article">
                            {item.resolution.article}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="action-stack" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  disabled={wrongCasesInSession.length === 0 && persistedWrongCount === 0}
                  onClick={handleRestartWrongOnly}
                >
                  틀린 문제만 다시 풀기 ({wrongCasesInSession.length || persistedWrongCount}문제)
                </button>
                <button
                  type="button"
                  className="btn btn-full"
                  onClick={handleRestartAll}
                >
                  현재 단원 처음부터 다시 풀기
                </button>
              </div>
            </section>
          ) : currentCase && currentProgress ? (
            <>
              <section className="panel" aria-label="사건 개요">
                <div className="case-header">
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className="badge badge-dark">{currentCase.caseNumber}</span>
                    <span className="badge badge-subtle">{currentCase.category}</span>
                  </div>
                  <span className="badge badge-subtle">
                    예상 획득 {gameState.currentCasePotentialScore}점
                  </span>
                </div>
                <h2 className="case-title">{currentCase.title}</h2>
                <div className="scene-slot" aria-label="사건 상황 이미지 영역">
                  <div className="scene-placeholder">
                    <div className="scene-placeholder-top">
                      <span className="badge">{currentCase.caseNumber}</span>
                      <span className="scene-ratio-label">16:9 SCENE SLOT</span>
                    </div>
                    <p className="scene-caption">{currentCase.imageScene}</p>
                  </div>
                  {resolvedImageSrc && (
                    <img
                      key={resolvedImageSrc}
                      src={resolvedImageSrc}
                      alt={currentCase.imageScene}
                      loading="eager"
                      decoding="async"
                      className={`scene-image${isCurrentImageLoaded ? ' scene-image-loaded' : ''}`}
                      onLoad={() =>
                        setLoadedImageSrcs((prev) =>
                          prev[resolvedImageSrc]
                            ? prev
                            : { ...prev, [resolvedImageSrc]: true },
                        )
                      }
                      onError={() =>
                        setFailedImageCaseIds((prev) => ({
                          ...prev,
                          [currentCase.id]: true,
                        }))
                      }
                    />
                  )}
                </div>
                <p className="case-situation">{currentCase.situation}</p>
              </section>

              {gameState.phase === 'playing' && (
                <>
                  <section className="question-box" aria-label="질문">
                    <div className="question-label">추리 질문</div>
                    <p className="question-text">{currentCase.question}</p>
                  </section>

                  <div className="hint-trigger-row">
                    <span className="hint-meta">
                      열린 힌트 {currentProgress.unlockedHintStages.length} / 3단계
                    </span>
                    <button
                      type="button"
                      className="btn"
                      onClick={handleOpenHintModal}
                    >
                      힌트 코인 ({gameState.hintCoins})
                    </button>
                  </div>

                  {gameState.lastFeedback && (
                    <div className="feedback-banner" role="alert">
                      {gameState.lastFeedback}
                    </div>
                  )}

                  <section className="choices-list" aria-label="객관식 보기">
                    {currentCase.choices.map((choice) => {
                      const alreadyWrong =
                        currentProgress.triedWrongChoiceIds.includes(choice.id);
                      return (
                        <button
                          key={choice.id}
                          type="button"
                          className={`choice-btn${alreadyWrong ? ' choice-btn-wrong' : ''}`}
                          onClick={() => handleSelectChoice(choice.id)}
                        >
                          <span className="choice-key">{choice.id}</span>
                          <span className="choice-body">
                            {choice.text}
                            {alreadyWrong && (
                              <span className="choice-tag"> [오답 확인됨]</span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                </>
              )}

              {gameState.phase === 'resolved' && (
                <section className="panel resolution-section" aria-label="정답 종결 카드">
                  <div className="case-header">
                    <span className="badge badge-dark">정답 · 사건 종결</span>
                    <span className="badge">+{currentProgress.earnedScore}점 획득</span>
                  </div>

                  {currentReviewRecord && (
                    <div className="panel-muted">
                      <p className="resolution-text">
                        복습 스케줄: {formatReviewInterval(currentReviewRecord.nextReviewAt, now)}{' '}
                        (연속 무힌트 정답 {currentReviewRecord.streak}회)
                      </p>
                    </div>
                  )}

                  <div className="resolution-block">
                    <p className="resolution-heading">정확한 조문 및 정의</p>
                    <p className="resolution-article">{currentCase.resolution.article}</p>
                    <p className="resolution-text">{currentCase.resolution.definition}</p>
                  </div>

                  <div className="resolution-block">
                    <p className="resolution-heading">핵심 해설</p>
                    <p className="resolution-text">{currentCase.resolution.explanation}</p>
                  </div>

                  <div className="resolution-block resolution-block-trap">
                    <p className="resolution-heading">시험 함정 포인트</p>
                    <p className="resolution-text">{currentCase.resolution.examTrap}</p>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary btn-full"
                    onClick={handleNextCase}
                  >
                    {gameState.currentIndex + 1 >= totalQueueCount
                      ? '최종 결과 보기'
                      : '다음 사건'}
                  </button>
                </section>
              )}
            </>
          ) : null}
        </main>
      </div>

      {isHintModalOpen && currentCase && currentProgress && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hint-modal-title"
          onClick={handleCloseHintModal}
        >
          <div className="modal-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h2 id="hint-modal-title" className="modal-title">
                힌트 코인 · {currentCase.caseNumber}
              </h2>
              <span className="badge">보유 코인 {gameState.hintCoins}</span>
            </div>

            {hintNotice && (
              <p className="hint-notice" role="alert">
                {hintNotice}
              </p>
            )}

            {currentCase.hints.map((hint) => {
              const isUnlocked = currentProgress.unlockedHintStages.includes(hint.stage);
              const isPreviousUnlocked =
                hint.stage === 1 ||
                currentProgress.unlockedHintStages.includes((hint.stage - 1) as 1 | 2);
              const canAfford = gameState.hintCoins >= hint.cost;

              return (
                <div
                  key={hint.stage}
                  className={`hint-card${isUnlocked ? ' hint-card-open' : ''}`}
                >
                  <div className="hint-card-header">
                    <span className="hint-card-label">{hint.label}</span>
                    <span className="badge badge-subtle">
                      {isUnlocked ? '열림' : `코인 ${hint.cost}`}
                    </span>
                  </div>

                  {isUnlocked ? (
                    <p className="hint-card-text">{hint.text}</p>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-full"
                      disabled={!isPreviousUnlocked || !canAfford}
                      onClick={() => handleUnlockHint(hint.stage)}
                    >
                      {!isPreviousUnlocked
                        ? '이전 단계 힌트를 먼저 여세요'
                        : !canAfford
                          ? '힌트 코인이 부족합니다'
                          : `코인 ${hint.cost}개로 ${hint.stage}단계 힌트 열기`}
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={handleCloseHintModal}
            >
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
