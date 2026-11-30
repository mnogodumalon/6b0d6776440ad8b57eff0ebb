/**
 * usePublicEntry — the WORKINGS of „a visitor makes one entry“, without a single pixel
 * (public-page-design, shape `entry`).
 *
 * What the page sends is the plan's, never a surface's decision: the visitor's typed fields
 * from the form; the reference to the record the page SHOWS (`shownRef` — the linked event's
 * one active question) from the record shown or picked here; the reference to the linked
 * record (`linkRef`) from the link unless the door presets it; the submission's key (one per
 * send, renewed by `another()`); the device code. The shown record is the subject list
 * narrowed IN CODE to the linked record and the plan's filter, and it is read FRESH before
 * every send — a record that is no longer active is never sent for.
 *
 *   const entry = usePublicEntry({ port, spec: ENTRIES['<slug>'], linkedId, draftKey: '<slug>' });
 *
 * `ENTRIES` (`@/config/entries`) is generated from plan + structure (`orchestrator/entries.py`).
 *   switch (entry.status) { case 'form': …; case 'done': …; case 'empty': …; … }
 *
 * What this device sent stays across a reload (as `useOptionVote` does): kept per page and
 * linked record, with the record the entry answered — a reload shows the sent state with the
 * device code and „another“; once the page shows ANOTHER record (the active question moved on)
 * the form is open again for it. `another()` forgets it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { tx } from '@/i18n';
import { fieldLookup, fieldRef } from './fields';
import { newRecordKey, rememberSubmission } from './ownSubmissions';
import type { JourneyPort, JourneyRecord } from './port';
import type { EntityKey } from './rules';
import { useJourneySubmit, type JourneySubmit, type PlanStep } from './useJourneySubmit';
import { useLiveList } from './useLiveList';
import { useStepForm, type StepForm, type SummaryItem } from './useStepForm';
import { rememberOwnRecord, useVisitorKey } from './visitorKey';

/** One entry page's pattern, generated from plan + structure (`@/config/entries`). */
export interface EntrySpec {
  /** the entity one send creates */
  entity: string;
  /** the visitor's typed fields, in the plan's order, with the page's required flag */
  fields: Array<{ key: string; required: boolean }>;
  /** → the record the link names; `preset`: the record's door fills it in (never sent) */
  linkRef: { field: string; preset: boolean } | null;
  /** → the record the page shows (the subject) */
  shownRef: string | null;
  /** the records the page shows: of the linked record (`parentRef`), holding the plan's filter */
  subject: {
    entity: string;
    parentRef: string | null;
    mode: 'all' | 'any';
    conditions: Array<{ field: string; value: string | boolean }>;
    /** 1 = the page shows the first one; otherwise several are offered for a pick */
    maxRecords: number | null;
    title: string | null;
    body: string[];
    scopedByDoor: boolean;
  } | null;
  /** the submission's secret key field (EF-50) */
  keyField: string | null;
  /** fields the device fills (its code) */
  deviceFields: string[];
  /** the entries so far: the listed columns and how they are narrowed */
  entries: { columns: string[]; by: 'shown' | 'link' | 'none'; ref: string | null } | null;
  /** entity → fields the code reads (the declaration's projection carries them) */
  reads: Record<string, string[]>;
}

export interface UsePublicEntryOptions {
  /** The page's door (`usePublicPage(slug).port`). */
  port: JourneyPort | null | undefined;
  /** The page's pattern: `ENTRIES['<slug>']`. */
  spec: EntrySpec;
  /** The record the page's link names, null for a page without one. */
  linkedId?: string | null;
  /** Keeps a half-sent submission across a reload (the plan runner's draft). */
  draftKey: string;
}

export interface PublicEntryView {
  /** loading · error (the shown records could not be read) · empty (nothing to answer) · form · done (this device sent — for the record shown) */
  status: 'loading' | 'error' | 'empty' | 'form' | 'done';
  reload: () => void;
  spec: EntrySpec;
  /** the records the visitor may answer about (after narrowing); one = it is shown, several = pick one */
  subjects: JourneyRecord[];
  /** the shown or picked record, null while several wait for a pick (or without a subject) */
  subject: JourneyRecord | null;
  /** several candidates: the visitor picks one before sending */
  needsPick: boolean;
  picked: string | null;
  pick: (id: string) => void;
  // ── the visitor's input ──
  form: StepForm;
  /** the typed fields, in the plan's order */
  fields: string[];
  /** a send was tried: what is missing may be marked */
  tried: boolean;
  send: (e?: FormEvent) => Promise<void>;
  submit: JourneySubmit;
  // ── after sending ──
  /** the typed answers as sent (kept across a reload) */
  sent: SummaryItem[];
  /** the device code the entry carries (a page shows it so the visitor finds it again), null without one */
  code: string | null;
  another: () => void;
  /** the entries so far (the plan's list of the created entity), newest first; [] when the page lists none */
  entries: JourneyRecord[];
}

function holds(rec: JourneyRecord, spec: NonNullable<EntrySpec['subject']>, linkedId: string | null | undefined): boolean {
  if (spec.parentRef && linkedId && fieldRef(rec, spec.parentRef) !== linkedId) return false;
  if (spec.conditions.length === 0) return true;
  const ok = spec.conditions.map(c => {
    const v = (rec.fields as Record<string, unknown>)[c.field];
    if (typeof c.value === 'boolean') return (v === true || v === 'true' || v === 1) === c.value;
    return fieldLookup(rec, c.field)?.key === c.value;
  });
  return spec.mode === 'any' ? ok.some(Boolean) : ok.every(Boolean);
}

/** What this device sent on a page (per page slug + linked record), kept in its storage. */
interface EntrySent {
  /** the record the entry answered (the shown subject), null on a page without one */
  subject: string | null;
  /** the typed answers as sent */
  sent: SummaryItem[];
  at: string;
}

function readSent(storeKey: string): EntrySent | null {
  try {
    const raw = window.localStorage.getItem(storeKey);
    const v = raw ? (JSON.parse(raw) as Partial<EntrySent>) : null;
    if (!v || typeof v !== 'object' || !Array.isArray(v.sent)) return null;
    return { subject: typeof v.subject === 'string' ? v.subject : null, sent: v.sent as SummaryItem[], at: String(v.at ?? '') };
  } catch {
    return null;
  }
}

function writeSent(storeKey: string, value: EntrySent | null): void {
  try {
    if (value) window.localStorage.setItem(storeKey, JSON.stringify(value));
    else window.localStorage.removeItem(storeKey);
  } catch { /* private mode: the page still works, the sent state lasts until a reload */ }
}

function newestFirst(a: JourneyRecord, b: JourneyRecord): number {
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id);
}

export function usePublicEntry({ port, spec, linkedId, draftKey }: UsePublicEntryOptions): PublicEntryView {
  const E = spec.entity as EntityKey;
  const S = spec.subject;
  const visitor = useVisitorKey();
  const subjectList = useLiveList(port, (S?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(S) });
  const entryList = useLiveList(port, E, { enabled: Boolean(spec.entries) });

  // the records this page may be about: the linked record's, holding the plan's filter
  const subjects = useMemo(() => {
    if (!S) return [];
    const rows = subjectList.records.filter(r => holds(r, S, linkedId));
    return S.maxRecords === 1 ? rows.slice(0, 1) : rows;
  }, [subjectList.records, S, linkedId]);
  const [picked, setPicked] = useState<string | null>(null);
  const needsPick = subjects.length > 1;

  // what this device sent here — the sent state holds while the page shows the record it answered
  const storeKey = `klar:entry:${draftKey}:${linkedId ?? ''}`;
  const [memory, setMemory] = useState<EntrySent | null>(() => readSent(storeKey));
  useEffect(() => { setMemory(readSent(storeKey)); }, [storeKey]);
  const remembered = memory !== null && (!S || (memory.subject !== null && subjects.some(r => r.id === memory.subject)));
  const subject = !S ? null
    : remembered ? subjects.find(r => r.id === memory?.subject) ?? null
      : needsPick ? subjects.find(r => r.id === picked) ?? null : subjects[0] ?? null;
  const subjectRef = useRef<JourneyRecord | null>(subject);
  subjectRef.current = subject;

  // ── the visitor's input ──────────────────────────────────────────────────────
  const fields = useMemo(() => spec.fields.map(f => f.key), [spec.fields]);
  const required = useMemo(() => Object.fromEntries(spec.fields.map(f => [f.key, f.required])), [spec.fields]);
  const form = useStepForm(E, { fields, required, autoComplete: true });
  const keyRef = useRef<string>(newRecordKey());

  const plan: PlanStep[] = useMemo(() => [{
    key: 'entry',
    entity: E,
    form,
    primary: true,
    values: () => ({
      ...(spec.shownRef && subjectRef.current ? { [spec.shownRef]: subjectRef.current.id } : {}),
      ...(spec.linkRef && !spec.linkRef.preset && linkedId ? { [spec.linkRef.field]: linkedId } : {}),
      ...(spec.keyField ? { [spec.keyField]: keyRef.current } : {}),
      ...Object.fromEntries(spec.deviceFields.map(k => [k, visitor])),
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }], [E, spec, linkedId, visitor]);

  const submit = useJourneySubmit(port as JourneyPort, plan, {
    draftKey,
    // read fresh at every send and resend: the shown record must still be the linked record's
    // and still hold the filter — never send for a record that changed meanwhile. A failed
    // read throws: offline is the layer's way (saved, sent when back online)
    check: async () => {
      const shown = subjectRef.current;
      if (!port || !S || !shown) return null;
      const now = await port.get(S.entity as EntityKey, shown.id);
      if (now && holds(now, S, linkedId)) return null;
      void subjectList.reload();
      return tx('Das ist inzwischen nicht mehr aktiv. Die Seite wurde aktualisiert.');
    },
  });

  const [tried, setTried] = useState(false);
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const result = submit.result;
    if (!result || handled.current === result) return;
    handled.current = result;
    const ids = Object.values(result.records).map(r => r.id).filter(Boolean);
    for (const id of ids) rememberOwnRecord(E, id);
    if (spec.keyField) rememberSubmission(E, ids, keyRef.current, { linkedId: linkedId ?? null });
    const next: EntrySent = { subject: subjectRef.current?.id ?? null, sent: form.summary(), at: new Date().toISOString() };
    writeSent(storeKey, next);
    setMemory(next);
    setTried(false);
    if (spec.entries) void entryList.reload();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submit.result]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submit.submitting || remembered) return;
    setTried(true);
    const ok = form.validate();
    if (!ok || (S && !subjectRef.current)) return;
    await submit.run();
  };

  const another = useCallback(() => {
    submit.reset();
    form.reset();
    keyRef.current = newRecordKey();
    handled.current = null;
    writeSent(storeKey, null);
    setMemory(null);
    setTried(false);
  }, [submit, form, storeKey]);

  const entries = useMemo(() => {
    const by = spec.entries;
    if (!by) return [];
    const want = by.by === 'shown' ? subject?.id ?? null : by.by === 'link' ? linkedId ?? null : null;
    const rows = by.ref && by.by !== 'none' ? entryList.records.filter(r => want !== null && fieldRef(r, by.ref as string) === want) : entryList.records;
    return [...rows].sort(newestFirst);
  }, [entryList.records, spec.entries, subject, linkedId]);

  const status: PublicEntryView['status'] =
    !port ? 'loading'
      : S && subjectList.loading && !subjectList.loaded ? 'loading'
        : S && subjectList.error && !subjectList.loaded ? 'error'
          : remembered ? 'done'
            : S && subjects.length === 0 ? 'empty' : 'form';

  return {
    status,
    reload: () => { void subjectList.reload(); void entryList.reload(); },
    spec, subjects, subject, needsPick, picked, pick: setPicked,
    form, fields, tried, send, submit,
    sent: remembered && memory ? memory.sent : [], code: spec.deviceFields.length ? visitor : null, another,
    entries,
  };
}
