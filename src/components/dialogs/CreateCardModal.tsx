import { Form, Field } from '../Form';
import { useLanguage } from '../../i18n/LanguageProvider';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { CardFormFields } from './CardFormFields';
import { ExcelImportFields } from './ExcelImportFields';
import { Modal } from '../Modal';
import SelectField from '../SelectField';
import { useExcelImport } from '../../hooks/useExcelImport';
import { cardFields, makeDraft, validateDraft } from '../../study/cards';
import {
  afterSave, cardDraftKey, createDraftWriter, discardDraft, isDeckDraft, listCardDrafts, switchKind,
  type CardInput, type SavedDraft,
} from '../../study/cardDraft';
import { deckKinds } from '../../study/decks';
import type { CardDraft, CardKind, Deck } from '../../types';

type Props = {
  accountId?: string;
  decks: Deck[];
  defaultDeckId?: string;
  onClose: () => void;
  saving: boolean;
  onCreate: (deckId: string, drafts: CardDraft[], keepOpen: boolean) => Promise<boolean>;
};

export function CreateCardModal({ defaultDeckId, accountId, ...props }: Props) {
  const [deckId, setDeckId] = useState(defaultDeckId || props.decks[0]?.id || '');
  const draftKey = cardDraftKey(deckId, accountId);
  return <CardEditor key={draftKey} {...props} deckId={deckId} setDeckId={setDeckId} draftKey={draftKey} />;
}

function CardEditor({ decks, deckId, setDeckId, draftKey, saving, onClose, onCreate }: Props & {
  deckId: string;
  setDeckId: (id: string) => void;
  draftKey: string;
}) {
  const { t, locale } = useLanguage();
  const deck = decks.find((item) => item.id === deckId);
  const defaultKind = (item?: Deck) => deckKinds.find((type) => type.icon === item?.icon)?.card ?? 'basic';
  const [draft, setDraft] = useState<CardInput>(() => ({
    kind: defaultKind(deck), values: [], explanation: '', bulk: false, input: '',
  }));
  const { kind, values, explanation, bulk, input } = draft;
  const [source, setSource] = useState<'paste' | 'excel'>('paste');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(() => listCardDrafts(draftKey));
  const choosing = pending.length > 0;
  const [deleting, setDeleting] = useState<SavedDraft>();
  const [writer] = useState(() => createDraftWriter(draftKey));
  const [storageFailed, setStorageFailed] = useState(false);
  const fields = cardFields[kind].fields;
  const excel = source === 'excel';
  const excelImport = useExcelImport(kind);
  const { excelRows, reading, fileError, excelRowError } = excelImport;
  const rows = excel
    ? excelRows
    : input
        .split(/\r?\n/)
        .flatMap((line, index) => (line.trim() ? [{ line: index + 1, values: line.split('\t') }] : []));
  const preview = values.some((value) => value?.trim());

  // Refresh only the picker. An incoming draft must never replace an open form.
  useEffect(() => {
    if (!choosing) return;
    function refresh(event: StorageEvent) {
      if (event.key === null || isDeckDraft(draftKey, event.key)) setPending(listCardDrafts(draftKey));
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [choosing, draftKey]);

  useLayoutEffect(() => {
    if (!choosing) setStorageFailed(!writer.write(draft));
  }, [writer, choosing, draft]);

  function resumeDraft(entry: SavedDraft) {
    writer.resume(entry);
    setDraft(entry.draft);
    setPending([]);
  }

  function discard(entry: SavedDraft) {
    try {
      discardDraft(entry);
      setDeleting(undefined);
      setPending(listCardDrafts(draftKey));
    } catch {
      setStorageFailed(true);
    }
  }

  const [savedCount, setSavedCount] = useState(0);
  const controls = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!savedCount) return;
    const field = controls.current?.closest('form')?.querySelector('textarea');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }, [savedCount]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !deck || (bulk && excel && (reading || fileError || excelRowError))) return;
    const entries = bulk ? rows : [{ line: 1, values: fields.map((_, index) => values[index] ?? '') }];
    for (const entry of entries) {
      const issue = validateDraft(kind, entry.values);
      if (issue) {
        setError(bulk ? t('import.pasteRow', { line: entry.line, error: t(...issue) }) : t(...issue));
        return;
      }
    }
    const drafts = entries.map((entry) => makeDraft(kind, entry.values));
    const note = explanation.trim();
    if (!bulk && note) drafts[0].explanation = note;
    const keepOpen = !bulk && (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'continue';
    if (!drafts.length || !(await onCreate(deck.id, drafts, keepOpen))) return;
    const remaining = afterSave(draft);
    if (!keepOpen) {
      if (!bulk || !excel) writer.write(remaining);
      return;
    }
    setDraft(remaining);
    setError('');
    setSavedCount(count => count + 1);
  };
  const deckPicker = (
    <SelectField
      label={t('nav.decks')}
      value={deckId}
      options={decks.map((item) => ({ value: item.id, label: item.title }))}
      onChange={setDeckId}
    />
  );
  if (choosing) {
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' });
    return (
      <Modal title={t('cards.add')} onClose={onClose}>
        <div className="sheet-form">
          {deckPicker}
          <section className="draft-prompt">
            <strong>{t('cards.draftFound')}</strong>
            <button type="button" className="draft-new" onClick={() => setPending([])}>
              {t('cards.newDraft')}
            </button>
            {storageFailed && <p role="alert">{t('cards.draftFailed')}</p>}
            {pending.map(entry => {
              const { kind, values, input, explanation, bulk } = entry.draft;
              const previewText = (bulk && input.trim()) || values.find(value => value.trim()) || explanation || input;
              return (
                <div className="draft-item" key={entry.key}>
                  <small>
                    {t(cardFields[kind].label)}{bulk && ' · ' + t('import.bulk')}
                    {entry.updatedAt && <time dateTime={new Date(entry.updatedAt).toISOString()}>{date.format(entry.updatedAt)}</time>}
                  </small>
                  <p dir="auto">{previewText.slice(0, 100)}</p>
                  {deleting?.key === entry.key && deleting.raw === entry.raw ? (
                    <>
                      <strong>{t('cards.confirmDiscard')}</strong>
                      <div className="draft-actions">
                        <button type="button" className="draft-new" onClick={() => setDeleting(undefined)}>{t('common.cancel')}</button>
                        <button type="button" className="draft-discard" onClick={() => discard(entry)}>{t('common.delete')}</button>
                      </div>
                    </>
                  ) : (
                    <div className="draft-actions">
                      <button type="button" className="big-primary" onClick={() => resumeDraft(entry)}>
                        {t('cards.resumeDraft')} <ArrowRight size={16} />
                      </button>
                      <button type="button" className="draft-discard" onClick={() => setDeleting(entry)}>
                        {t('cards.deleteDraft')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={t('cards.add')} onClose={onClose}>
      <Form className="sheet-form card-create-form" inert={saving} onSubmit={submit} onInput={() => setError('')}>
        {deckPicker}
        {storageFailed && <p className="form-error" role="alert">{t('cards.draftFailed')}</p>}
        <div className="entry-modes">
          <button
            type="button"
            aria-pressed={!bulk}
            onClick={() => {
              setDraft({ ...draft, bulk: false });
              setError('');
            }}
          >
            {t('import.manual')}
          </button>
          <button
            type="button"
            aria-pressed={bulk}
            onClick={() => {
              setDraft({ ...draft, bulk: true });
              setError('');
            }}
          >
            {t('import.bulk')}
          </button>
        </div>
        <SelectField
          label={t('cards.type')}
          value={kind}
          options={(Object.keys(cardFields) as CardKind[]).map((type) => ({
            value: type,
            label: t(cardFields[type].label),
          }))}
          onChange={(type) => {
            if (kind === type) return;
            setDraft(switchKind(draft, type));
            if (excelImport.fileName) void excelImport.loadWorkbook();
            setError('');
          }}
        />
        {bulk ? (
          <div className="bulk-field">
            <div className="entry-modes bulk-sources" role="group" aria-label={t('import.method')}>
              <button
                type="button"
                aria-pressed={!excel}
                onClick={() => {
                  setSource('paste');
                  setError('');
                }}
              >
                {t('import.paste')}
              </button>
              <button
                type="button"
                aria-pressed={excel}
                onClick={() => {
                  setSource('excel');
                  setError('');
                }}
              >
                {t('import.excel')}
              </button>
            </div>
            {excel ? (
              <ExcelImportFields key={kind} kind={kind} excelImport={excelImport} />
            ) : (
              <>
                <label htmlFor="bulk-cards">{t('import.fromSheet')}</label>
                <div id="bulk-cards-hint" className="field-hint">
                  <span>{t('import.pasteHint')}</span>
                  <span>
                    <strong>{t('import.order')}</strong> {fields.map(field => t(field === 'cards.field.example' ? 'cards.field.optionalExample' : field)).join(' → ')}
                  </span>
                </div>
                <Field as="textarea"
                  id="bulk-cards"
                  aria-describedby="bulk-cards-hint"
                  required
                  rows={5}
                  value={input}
                  onChange={(e) => setDraft({ ...draft, input: e.target.value })}
                />
              </>
            )}
          </div>
        ) : (
          <CardFormFields
            kind={kind}
            values={values}
            onChange={values => setDraft({ ...draft, values })}
            explanation={explanation}
            onExplanationChange={explanation => setDraft({ ...draft, explanation })}
            theme={deck?.theme}
            saving={saving}
          />
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div ref={controls} className="card-save-actions">
          {!bulk && savedCount > 0 && !preview && (
            <span role="status">{t('cards.savedNext', { count: savedCount })}</span>
          )}
          <button
            className="big-primary form-submit"
            disabled={saving || !deck || (bulk && (!rows.length || (excel && Boolean(reading || fileError || excelRowError))))}
          >
            {bulk ? t('import.submit', { count: excel && excelRowError ? 0 : rows.length }) : t('cards.save')}
            <ArrowRight size={18} />
          </button>
          {!bulk && (
            <button type="submit" value="continue" className="save-another" disabled={saving || !deck}>
              {t('cards.continue')}
            </button>
          )}
        </div>
      </Form>
    </Modal>
  );
}
