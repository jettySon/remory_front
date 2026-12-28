import { Clock3 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageProvider';
import { localDay } from '../study/review';

export type Upcoming = { at: number; count: number };

export function NextReview({ next }: { next: Upcoming }) {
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
  return (
    <div className="next-review">
      <span><Clock3 size={14} aria-hidden="true" />{t('review.next')} · {t('common.cards', { count: next.count })}</span>
      <time dateTime={date.toISOString()}>{day} {time}</time>
    </div>
  );
}
