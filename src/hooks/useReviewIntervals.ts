import { useMemo } from 'react';
import type { Translate } from '../i18n/messages';
import { nextReviewAt } from '../study/reviewScheduler';
import type { Rating, ReviewLog, StudyCard } from '../types';
import { useStudyQuery } from './useStudyQuery';

export const ratings: Rating[] = ['again', 'hard', 'good', 'easy'];
type Intervals = Record<Rating, number>;

export function formatInterval(seconds: number, t: Translate) {
  if (seconds < 3600) return t('review.inMinutes', { count: Math.max(1, Math.round(seconds / 60)) });
  if (seconds < 86400) return t('review.inHours', { count: Math.round(seconds / 360) / 10 });
  return t('review.inDays', { count: Math.round(seconds / 8640) / 10 });
}

export function useReviewIntervals(card: StudyCard | undefined, token: string | undefined, logs: ReviewLog[]) {
  // A signed-in library only includes the last review. Ask the server for its full-history estimates.
  const needsHistory = Boolean(token && card && card.repetitions > 0);
  const remote = useStudyQuery<Intervals>(needsHistory ? token : undefined,
    '/study/cards/' + encodeURIComponent(card?.id ?? '') + '/intervals', card?.repetitions ?? 0);
  const local = useMemo(() => {
    if (!card || needsHistory) return;
    const now = Date.now();
    const history = logs.filter(log => log.cardId === card.id);
    const seconds = {} as Intervals;
    for (const rating of ratings) {
      const due = nextReviewAt(history, {
        id: '', cardId: card.id, rating, mode: 'scheduled', date: new Date(now).toISOString(),
      });
      seconds[rating] = (Date.parse(due) - now) / 1000;
    }
    return seconds;
  }, [card, logs, needsHistory]);
  return { seconds: needsHistory ? remote.data : local, failed: remote.failed, loading: remote.loading };
}
