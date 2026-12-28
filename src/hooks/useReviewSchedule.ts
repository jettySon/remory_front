import { useEffect, useState } from 'react';
import type { StudyCard } from '../types';

// Re-render as soon as a card becomes due, including after returning from the background.
export function useReviewSchedule(cards: StudyCard[]) {
  const [, tick] = useState(0);
  const now = Date.now();
  let dueCount = 0;
  let next = Infinity;
  let count = 0;
  for (const card of cards) {
    const at = Date.parse(card.dueAt);
    if (!Number.isFinite(at)) continue;
    if (at <= now) {
      dueCount++;
      continue;
    }
    if (Math.floor(at / 60000) === Math.floor(next / 60000)) count++;
    else if (at < next) count = 1;
    next = Math.min(next, at);
  }
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const wake = Math.min(next, midnight.getTime());
  useEffect(() => {
    const refresh = () => tick(value => value + 1);
    const timeout = window.setTimeout(refresh, Math.max(0, wake - Date.now()) + 20);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [wake]);
  return { dueCount, next: Number.isFinite(next) ? { at: next, count } : undefined };
}
