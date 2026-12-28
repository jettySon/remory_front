import { newStudyId } from './review';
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

export type SavedDraft = {
  key: string;
  raw: string;
  draft: CardInput;
  updatedAt?: number;
};

function readEntry(key: string): SavedDraft | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const draft: CardInput & { updatedAt?: number } = JSON.parse(raw);
    if (!validFields(draft) || typeof draft.kind !== 'string' || !Object.hasOwn(cardFields, draft.kind)
      || typeof draft.bulk !== 'boolean') return;
    if (draft.alternatives && !Object.entries(draft.alternatives).every(([key, value]) =>
      key !== draft.kind && Object.hasOwn(cardFields, key) && validFields(value))) return;
    const updatedAt = typeof draft.updatedAt === 'number' && Number.isFinite(new Date(draft.updatedAt).getTime())
      ? draft.updatedAt : undefined;
    if (hasText(draft)) return { key, raw, updatedAt, draft: resumableInput(draft) };
  } catch { /* An unreadable draft must not block card creation. */ }
}

// Older versions wrote a single draft directly to the deck key.
export const isDeckDraft = (deckKey: string, key: string) =>
  key === deckKey || key.startsWith(deckKey + ':draft:');

export function listCardDrafts(deckKey: string): SavedDraft[] {
  try {
    return Object.keys(localStorage)
      .filter(key => isDeckDraft(deckKey, key))
      .map(readEntry)
      .filter((entry): entry is SavedDraft => Boolean(entry))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  } catch {
    return [];
  }
}

export function discardDraft(entry: SavedDraft) {
  // A different tab may still be typing in the original editor.
  if (localStorage.getItem(entry.key) === entry.raw) localStorage.removeItem(entry.key);
}

// Each mounted editor writes to its own key, even when two tabs resume the same draft.
// Do not retire the previous entry until the replacement has been written successfully.
export function createDraftWriter(deckKey: string) {
  let key: string | undefined;
  let previous: SavedDraft | undefined;
  return {
    resume(entry: SavedDraft) { previous = entry; },
    write(draft: CardInput) {
      if (draft === previous?.draft) return true;
      try {
        if (hasText(draft)) {
          key ??= deckKey + ':draft:' + newStudyId();
          const updatedAt = Date.now();
          // Filling a later field first leaves holes, serialized as null by JSON.
          const raw = JSON.stringify({ ...draft, updatedAt }, (_, value) => value === undefined ? '' : value);
          localStorage.setItem(key, raw);
          if (previous && previous.key !== key) discardDraft(previous);
          previous = { key, raw, draft, updatedAt };
        } else if (previous) {
          discardDraft(previous);
          previous = undefined;
          key = undefined;
        }
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function removeDeckDrafts(deckKey: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (isDeckDraft(deckKey, key)) localStorage.removeItem(key);
    }
  } catch { /* Storage may be disabled. */ }
}

export function removeAccountDrafts(accountId: string) {
  try {
    const prefix = ownerPrefix(accountId);
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch { /* Storage may be disabled. */ }
}
