import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isDue, newStudyId } from '../study/review';
import { choiceVersion, emptyProgress, loadProgress, reconcileProgress, sameSession, storeProgress, unfinished, type ReviewProgress } from '../study/reviewProgress';
import type { FirstRecall, Rating, ReviewMode, StudyCard } from '../types';

export function useReviewSession(
  cards: StudyCard[],
  recordReview: (cardId: string, rating: Rating, mode: ReviewMode, id: string, firstRecall?: FirstRecall) => Promise<boolean>,
  newCardIds: ReadonlySet<string>,
  storageKey?: string,
  undoReview?: (id: string, before: StudyCard) => Promise<boolean>,
) {
  const [sessionId, setSessionId] = useState(0);
  const [owner, setOwner] = useState(storageKey);
  const available = useMemo(() => new Map(cards.map(card => [card.id, card])), [cards]);
  // The first entry is the visible run, even on its completion screen.
  const [sessions, setSessions] = useState(() => loadProgress(storageKey, available));
  const state = sessions[0] ?? emptyProgress;
  const pending = owner === storageKey ? sessions.filter(unfinished) : [];
  const suggested = pending.find(item => item.progress > 0 || item.flipped) ?? pending[0];
  const freeRemaining = new Map<string, number>();
  for (const item of pending) {
    if (item.mode === 'free' && item.deckId) freeRemaining.set(item.deckId, item.queue.length - item.progress);
  }
  const scheduled = new Map(pending.filter(item => item.mode === 'scheduled').map(item => [item.deckId, item]));
  function updateActive(update: (previous: ReviewProgress) => ReviewProgress) {
    setSessions(([active, ...rest]) => [update(active), ...rest]);
  }
  const [last, setLast] = useState<{
    id: string; rating: Rating; card: StudyCard; previous: ReviewProgress;
    typedAnswer?: string; expires: number;
  }>();
  const undoing = useRef(false);
  useEffect(() => {
    if (!last) return;
    const timer = window.setTimeout(() => setLast(undefined), Math.max(0, last.expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [last]);
  const [typedAnswer, setTypedAnswer] = useState<string>();
  const { queue, progress, mode, deckId, hasNewCards, flipped, missed: missedCardIds } = state;
  const current = available.get(queue[progress]);
  const total = queue.length;
  const finished = total > 0 && progress === total;
  const reviewAttempt = useRef<{ id: string; rating: Rating; firstRecall?: FirstRecall; saving: boolean } | null>(null);

  useEffect(() => {
    if (storageKey === owner) return;
    reviewAttempt.current = null;
    setTypedAnswer(undefined);
    setLast(undefined);
    setOwner(storageKey);
    setSessions(loadProgress(storageKey, available));
  }, [storageKey, owner, available]);

  useLayoutEffect(() => {
    if (owner !== storageKey || reviewAttempt.current?.saving) return;
    const reconciled = sessions.map(item => reconcileProgress(item, available));
    if (reconciled.some((item, index) => item !== sessions[index])) {
      const active = reconciled[0];
      if (active.queue[active.progress] !== queue[progress] || (active !== state && active.retryChoice)) {
        reviewAttempt.current = null;
        setTypedAnswer(undefined);
      }
      setSessions(reconciled.filter((item, index) => index === 0 || unfinished(item)));
    }
  }, [available, owner, storageKey, sessions, state]);

  useEffect(() => {
    if (!owner || owner !== storageKey) return;
    // A second tab may have studied a different deck since this tab opened.
    const others = loadProgress(owner, available).filter(item => !sameSession(item, state));
    storeProgress(owner, [state, ...others]);
  }, [owner, storageKey, sessions, available]);

  function activate(next: ReviewProgress) {
    if (state === next || undoing.current) return;
    setLast(undefined);
    setSessionId(previous => previous + 1);
    reviewAttempt.current = null;
    setTypedAnswer(undefined);
    setSessions([next, ...pending.filter(item => !sameSession(item, next))]);
  }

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
    activate({ ...emptyProgress, queue: shuffled, deckId: selectedDeckId, mode: nextMode, hasNewCards: includesNewCards });
  }

  function start(deckId: string) {
    // 덱을 지정하지 않았다고 전체 덱으로 범위를 넓히지 않는다.
    const saved = scheduled.get(deckId);
    if (saved) return activate(saved);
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

  function startFree(deckId: string, restart = false) {
    const saved = !restart && pending.find(item => item.mode === 'free' && item.deckId === deckId);
    if (saved) return activate(saved);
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
    updateActive(previous => {
      const next = { ...previous, flipped: !previous.flipped };
      if (choosing && !previous.flipped) {
        next.choiceVersion = choiceVersion(current);
        next.retryChoice = false;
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

  async function undo() {
    if (!undoReview || !last || owner !== storageKey || reviewAttempt.current || undoing.current
        || Date.now() >= last.expires) return;
    undoing.current = true;
    try {
      if (!await undoReview(last.id, last.card)) return;
      setLast(undefined);
      setTypedAnswer(last.typedAnswer);
      setSessionId(value => value + 1);
      updateActive(() => last.previous);
    } finally {
      undoing.current = false;
    }
  }

  async function rate(rating: Rating) {
    if (!current || !flipped || reviewAttempt.current?.saving || undoing.current) return;
    setLast(undefined);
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
    if (undoReview) setLast({
      id: attempt.id, rating: attempt.rating, card: current, previous: state,
      typedAnswer, expires: Date.now() + 5000,
    });
    const missed = mode === 'scheduled' && (attempt.rating === 'again' || attempt.firstRecall === 'choice_incorrect');
    reviewAttempt.current = null;
    setTypedAnswer(undefined);
    updateActive(previous => ({
      ...previous, progress: previous.progress + 1, flipped: false, firstChoice: undefined, choiceIndex: undefined,
      choiceVersion: undefined, retryChoice: undefined,
      missed: missed ? [...previous.missed, current.id] : previous.missed,
    }));
  }

  return {
    sessionId,
    resumable: Boolean(suggested),
    suggested,
    scheduled,
    freeRemaining,
    resume: () => { if (suggested) activate(suggested); },
    retryChoice: state.retryChoice,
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
    undo,
    lastRating: owner === storageKey ? last : undefined,
    firstChoiceMissed: state.firstChoice === 'choice_incorrect',
    pendingRating: reviewAttempt.current?.rating,
  };
}
