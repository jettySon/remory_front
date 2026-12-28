import { Form, Field } from '../Form';
import { useLanguage } from '../../i18n/LanguageProvider';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { CardFormFields } from './CardFormFields';
import { ExcelImportFields } from './ExcelImportFields';
import { Modal } from '../Modal';
import SelectField from '../SelectField';
import { useExcelImport } from '../../hooks/useExcelImport';
import { cardFields, makeDraft, validateDraft } from '../../study/cards';
import { cardDraftKey, hasText, readCardDraft, saveCardDraft } from '../../study/cardDraft';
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
  const { t } = useLanguage();
  const deck = decks.find((item) => item.id === deckId);
  const defaultKind = (item?: Deck) => deckKinds.find((type) => type.icon === item?.icon)?.card ?? 'basic';
  const [kind, setKind] = useState<CardKind>(() => defaultKind(deck));
  const [values, setValues] = useState<string[]>([]);
  const [explanation, setExplanation] = useState('');
  const [bulk, setBulk] = useState(false);
  const [input, setInput] = useState('');
  const [source, setSource] = useState<'paste' | 'excel'>('paste');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(() => readCardDraft(draftKey));
  const [storageFailed, setStorageFailed] = useState(false);
  const edited = useRef(false);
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

  // Persist before the browser can navigate away. Opening a deck never overwrites an existing draft.
  useLayoutEffect(() => {
    if (pending) return;
    const draft = { kind, values, explanation, input, bulk };
    if (!edited.current && !hasText(draft)) return;
    edited.current = true;
    setStorageFailed(!saveCardDraft(draftKey, draft));
  }, [draftKey, pending, kind, values, explanation, input, bulk]);

  function resumeDraft() {
    if (!pending) return;
    setKind(pending.kind);
    setValues(pending.values);
    setExplanation(pending.explanation);
    setInput(pending.input);
    setBulk(Boolean(pending.input.trim()) && (pending.bulk || !hasText({ ...pending, input: '' })));
    setPending(undefined);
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
    // A successful import must not discard a partially typed card (or vice versa).
    if (!keepOpen) {
      if (!bulk || !excel) saveCardDraft(draftKey, {
        kind, values: bulk ? values : [], explanation: bulk ? explanation : '',
        input: bulk ? '' : input, bulk: !bulk,
      });
      return;
    }
    setValues([]);
    setExplanation('');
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
  if (pending) {
    const previewText = (pending.bulk && pending.input.trim()) || pending.values.find(value => value.trim())
      || pending.explanation || pending.input;
    return (
      <Modal title={t('cards.add')} onClose={onClose}>
        <div className="sheet-form">
          {deckPicker}
          <section className="draft-prompt">
            <strong>{t('cards.draftFound')}</strong>
            <p dir="auto">{previewText.slice(0, 100)}</p>
            <button type="button" className="big-primary" onClick={resumeDraft}>
              {t('cards.resumeDraft')} <ArrowRight size={18} />
            </button>
            <button type="button" className="restart-free" onClick={() => {
              setStorageFailed(!saveCardDraft(draftKey));
              setPending(undefined);
            }}>{t('cards.discardDraft')}</button>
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
              setBulk(false);
              setError('');
            }}
          >
            {t('import.manual')}
          </button>
          <button
            type="button"
            aria-pressed={bulk}
            onClick={() => {
              setBulk(true);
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
            setKind(type);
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
              <ExcelImportFields kind={kind} excelImport={excelImport} />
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
                  onChange={(e) => setInput(e.target.value)}
                />
              </>
            )}
          </div>
        ) : (
          <CardFormFields
            kind={kind}
            values={values}
            onChange={setValues}
            explanation={explanation}
            onExplanationChange={setExplanation}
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
