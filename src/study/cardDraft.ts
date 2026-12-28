import type { CardKind } from '../types';
import { cardFields } from './cards';

export const draftPrefix = 'remory-card-draft-v1:';
const ownerPrefix = (accountId?: string) =>
  draftPrefix + (accountId ? 'account:' + encodeURIComponent(accountId) : 'guest') + ':';

export function cardDraftKey(deckId: string, accountId?: string) {
  return ownerPrefix(accountId) + deckId;
}

export type CardInput = {
  kind: CardKind;
  values: string[];
  explanation: string;
  input: string;
  bulk: boolean;
};

export function hasText(draft: CardInput) {
  return Boolean(draft.input.trim() || draft.explanation.trim() || draft.values.some(value => value?.trim()));
}

export function readCardDraft(key: string): CardInput | undefined {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (draft && typeof draft.kind === 'string' && Object.hasOwn(cardFields, draft.kind)
      && Array.isArray(draft.values) && draft.values.length <= 4
      && draft.values.every((v: unknown) => typeof v === 'string')
      && typeof draft.explanation === 'string' && typeof draft.input === 'string'
      && typeof draft.bulk === 'boolean' && hasText(draft)) return draft;
  } catch { /* An unreadable draft must not block card creation. */ }
}

export function saveCardDraft(key: string, draft?: CardInput) {
  try {
    if (draft && hasText(draft)) {
      // Filling a later field first leaves holes, serialized as null by JSON.
      const values = Array.from(draft.values, value => value ?? '');
      localStorage.setItem(key, JSON.stringify({ ...draft, values }));
    } else {
      localStorage.removeItem(key);
    }
    return true;
  } catch {
    return false;
  }
}

export function removeAccountDrafts(accountId: string) {
  try {
    const prefix = ownerPrefix(accountId);
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch { /* Storage may be disabled. */ }
}
