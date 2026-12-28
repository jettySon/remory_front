import { useEffect, useMemo, useRef, useState } from 'react';
import { isDue, newStudyId } from '../study/review';
import { emptyProgress, loadProgress, reconcileProgress, storeProgress } from '../study/reviewProgress';
import type { FirstRecall, Rating, ReviewMode, StudyCard } from '../types';

export function useReviewSession(
  cards: StudyCard[],
  recordReview: (cardId: string, rating: Rating, mode: ReviewMode, id: string, firstRecall?: FirstRecall) => Promise<boolean>,
  newCardIds: ReadonlySet<string>,
  storageKey?: string,
) {
  const [sessionId, setSessionId] = useState(0);
  const [owner, setOwner] = useState(storageKey);
  const [state, setState] = useState(() => loadProgress(storageKey, cards));
  const [typedAnswer, setTypedAnswer] = useState<string>();
  const { queue, progress, mode, deckId, hasNewCards, flipped, missed: missedCardIds } = state;
  const current = useMemo(() => cards.find((card) => card.id === queue[progress]), [cards, queue, progress]);
  const total = queue.length;
  const finished = total > 0 && progress === total;
  const reviewAttempt = useRef<{ id: string; rating: Rating; firstRecall?: FirstRecall; saving: boolean } | null>(null);

  useEffect(() => {
    if (storageKey === owner) return;
    reviewAttempt.current = null;
    setTypedAnswer(undefined);
    setOwner(storageKey);
    setState(loadProgress(storageKey, cards));
  }, [storageKey, owner, cards]);

  useEffect(() => {
    if (owner !== storageKey || reviewAttempt.current?.saving) return;
    const reconciled = reconcileProgress(state, cards);
    if (reconciled !== state) {
      if (reconciled.queue[reconciled.progress] !== queue[progress]) {
        reviewAttempt.current = null;
        setTypedAnswer(undefined);
      }
      setState(reconciled);
    }
  }, [cards, owner, storageKey, state]);

  useEffect(() => {
    if (owner && owner === storageKey) storeProgress(owner, state);
  }, [owner, storageKey, state]);

  const missedForPractice = useMemo(() => {
    if (!finished || mode !== 'scheduled' || !missedCardIds.length) return [];
    const available = new Set(cards.map((card) => card.id));
    return missedCardIds.filter((id) => available.has(id));
  }, [cards, finished, missedCardIds, mode]);

  function startQueue(ids: string[], nextMode: ReviewMode, selectedDeckId: string | null, includesNewCards = false) {
    // 세션 시작 시 순서만 섞어 평가 중에는 현재 카드와 진행 순서가 바뀌지 않게 한다.
    const shuffled = [...ids];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    setSessionId((previous) => previous + 1);
    reviewAttempt.current = null;
    setTypedAnswer(undefined);
    setState({ ...emptyProgress, queue: shuffled, deckId: selectedDeckId, mode: nextMode, hasNewCards: includesNewCards });
  }

  function start(deckId: string) {
    // 덱을 지정하지 않았다고 전체 덱으로 범위를 넓히지 않는다.
    const due = cards.filter((card) => isDue(card) && card.deckId === deckId);
    startQueue(
      due.map((card) => card.id),
      'scheduled',
      deckId || null,
      due.some((card) => newCardIds.has(card.id)),
    );
  }

  function startPractice(ids: string[]) {
    const existing = new Set(cards.map((card) => card.id));
    startQueue(
      ids.filter((id) => existing.has(id)),
      'focus',
      null,
    );
  }

  function startMissedPractice() {
    if (missedForPractice.length) startQueue(missedForPractice, 'focus', deckId);
  }

  function startFree(deckId: string) {
    startQueue(
      cards.filter((card) => card.deckId === deckId).map((card) => card.id),
      'free',
      deckId,
    );
  }

  function flip(answer?: string) {
    if (!current) return;
    const choosing = Boolean(current.choices?.length);
    if (!choosing && answer !== undefined) setTypedAnswer(answer);
    setState(previous => {
      const next = { ...previous, flipped: !previous.flipped };
      if (choosing && !previous.flipped) {
        if (answer !== undefined) next.choiceIndex = current.choices?.indexOf(answer);
        // Only the first choice made before revealing the answer counts.
        if (mode === 'scheduled' && !previous.firstChoice) {
          next.firstChoice = answer === undefined ? 'choice_revealed'
            : answer === current.back ? 'choice_correct' : 'choice_incorrect';
        }
      }
      return next;
    });
  }

  async function rate(rating: Rating) {
    if (!current || !flipped || reviewAttempt.current?.saving) return;
    const selfReport = rating === 'again' ? 'self_missed' : 'self_recalled';
    const measuredRecall = current.choices?.length ? state.firstChoice : selfReport;
    const firstRecall = mode === 'scheduled' ? measuredRecall : undefined;
    // 같은 복습 ID·평가·첫 시도 결과를 재사용해 저장 재시도에도 한 번만 기록한다.
    const attempt = reviewAttempt.current ?? { id: newStudyId(), rating, firstRecall, saving: false };
    reviewAttempt.current = attempt;
    attempt.saving = true;
    try {
      const saved = await recordReview(current.id, attempt.rating, mode, attempt.id, attempt.firstRecall);
      if (!saved || reviewAttempt.current !== attempt) return;
    } finally {
      attempt.saving = false;
    }
    const missed = mode === 'scheduled' && (attempt.rating === 'again' || attempt.firstRecall === 'choice_incorrect');
    reviewAttempt.current = null;
    setTypedAnswer(undefined);
    setState(previous => ({
      ...previous, progress: previous.progress + 1, flipped: false, firstChoice: undefined, choiceIndex: undefined,
      missed: missed ? [...previous.missed, current.id] : previous.missed,
    }));
  }

  return {
    sessionId,
    resumable: Boolean(current && owner === storageKey && !finished),
    selectedChoice: state.choiceIndex !== undefined ? current?.choices?.[state.choiceIndex] : undefined,
    typedAnswer,
    current,
    progress,
    total,
    flipped,
    finished,
    mode,
    hasNewCards,
    deckId,
    start,
    startPractice,
    startMissedPractice,
    missedCount: missedForPractice.length,
    startFree,
    flip,
    rate,
    pendingRating: reviewAttempt.current?.rating,
  };
}
