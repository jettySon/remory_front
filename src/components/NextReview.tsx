import { ChevronRight, Clock3 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageProvider';
import { localDay } from '../study/review';

export type Upcoming = { at: number; count: number; deckId: string; title: string };

export function NextReview({ next, openDeck }: { next: Upcoming; openDeck?: (id: string) => void }) {
  const { locale, t } = useLanguage();
  const date = new Date(next.at);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const day = localDay(date) === localDay(today) ? relative.format(0, 'day')
    : localDay(date) === localDay(tomorrow) ? relative.format(1, 'day')
    : new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date);
  const content = (
    <>
      <span><Clock3 size={14} aria-hidden="true" />{t('review.next')} · {t('common.cards', { count: next.count })}</span>
      {openDeck && (
        <span className="next-deck">
          <strong>{next.title}</strong><ChevronRight size={15} aria-hidden="true" />
        </span>
      )}
      <time dateTime={date.toISOString()}>{day} {time}</time>
    </>
  );
  return openDeck ? (
    <button type="button" className="next-review" onClick={() => openDeck(next.deckId)}>{content}</button>
  ) : <div className="next-review">{content}</div>;
}
