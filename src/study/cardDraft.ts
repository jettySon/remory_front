import type { CardKind } from '../types';
import { cardFields } from './cards';

export const draftPrefix = 'remory-card-draft-v1:';
const ownerPrefix = (accountId?: string) =>
  draftPrefix + (accountId ? 'account:' + encodeURIComponent(accountId) : 'guest') + ':';

export function cardDraftKey(deckId: string, accountId?: string) {
  return ownerPrefix(accountId) + deckId;
}

type KindInput = {
  values: string[];
  explanation: string;
  input: string;
};
export type CardInput = KindInput & {
  kind: CardKind;
  bulk: boolean;
  alternatives?: Partial<Record<CardKind, KindInput>>;
};

function hasManual(input: KindInput) {
  return Boolean(input.explanation.trim() || input.values.some(value => value?.trim()));
}

function hasFields(input: KindInput) {
  return Boolean(input.input.trim() || hasManual(input));
}

export function hasText(draft: CardInput) {
  return hasFields(draft) || Object.values(draft.alternatives ?? {}).some(hasFields);
}

export function switchKind(draft: CardInput, kind: CardKind): CardInput {
  if (draft.kind === kind) return draft;
  const { values, explanation, input, bulk } = draft;
  const alternatives = { ...draft.alternatives };
  const saved = alternatives[kind];
  delete alternatives[kind];
  if (hasFields(draft)) alternatives[draft.kind] = { values, explanation, input };
  // A cloze sentence and its missing word do not form a question/answer pair.
  const pair = kind === 'cloze' || draft.kind === 'cloze' ? [] : values.slice(0, 2);
  return { kind, bulk, alternatives, ...(saved ?? { values: pair, explanation: '', input: '' }) };
}

// Use the last non-empty type when a user closed the editor on an empty tab.
export function resumableInput(draft: CardInput): CardInput {
  const fallback = (Object.keys(draft.alternatives ?? {}) as CardKind[]).pop();
  const current = !hasFields(draft) && fallback ? switchKind(draft, fallback) : draft;
  return { ...current, bulk: Boolean(current.input.trim()) && (current.bulk || !hasManual(current)) };
}

export function afterSave(draft: CardInput): CardInput {
  // Switching types previews alternatives of one card. Keep the other entry mode intact.
  const clear = (fields: KindInput): KindInput => draft.bulk
    ? { values: fields.values, explanation: fields.explanation, input: '' }
    : { values: [], explanation: '', input: fields.input };
  const alternatives: CardInput['alternatives'] = {};
  for (const [kind, fields] of Object.entries(draft.alternatives ?? {})) {
    const left = clear(fields);
    if (hasFields(left)) alternatives[kind as CardKind] = left;
  }
  return { kind: draft.kind, bulk: draft.bulk, alternatives, ...clear(draft) };
}

function validFields(fields: KindInput) {
  return fields && Array.isArray(fields.values) && fields.values.length <= 4
    && fields.values.every(v => typeof v === 'string')
    && typeof fields.explanation === 'string' && typeof fields.input === 'string';
}

export function readCardDraft(key: string): CardInput | undefined {
  try {
    const draft: CardInput = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!validFields(draft) || typeof draft.kind !== 'string' || !Object.hasOwn(cardFields, draft.kind)
      || typeof draft.bulk !== 'boolean') return;
    if (draft.alternatives && !Object.entries(draft.alternatives).every(([key, value]) =>
      key !== draft.kind && Object.hasOwn(cardFields, key) && validFields(value))) return;
    if (hasText(draft)) return resumableInput(draft);
  } catch { /* An unreadable draft must not block card creation. */ }
}

export function saveCardDraft(key: string, draft?: CardInput) {
  try {
    if (draft && hasText(draft)) {
      // Filling a later field first leaves holes, serialized as null by JSON.
      localStorage.setItem(key, JSON.stringify(draft, (_, value) => value === undefined ? '' : value));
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
