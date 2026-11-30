/**
 * useHelferschichtenPlanenFlow — the plumbing of the flow « Helferschichten planen », generated from the plan.
 *
 * Writes `helferschichten` SEVERAL times — one record per entry of `flow.lists.helferschichten`; the form is the editor of one entry: asks `veranstaltung`, `bezeichnung`, `beginn`, `ende`, `benoetigte_helfer`, `helfer`, `bemerkung`.
 * The hook OWNS: the form(s) with exactly these fields and the plan's required
 * ingredients, one record search per picked field (columns and filter from
 * the plan), and the submit plan with its fixed and derived values. A page
 * that only calls `flow.submit.run()` cannot write a field the plan does not
 * know — there is no way to spell it.
 *
 * YOU decide what a person notices, through the options:
 *   steps     which wizard step asks which field (default: one step per pick,
 *             then one for the typed fields, then "Prüfen" = step 4)
 *   items     how a search hit is displayed per pick (title, subtitle, status …)
 *   initial   prefills for typed fields
 *   messages  the sentence for an empty required field, per field
 *
 *   Lists (several records of one entity per run): `flow.lists.<key>` holds the
 *   entries — `add()` validates the editor form and takes its values as one more
 *   record, `remove(id)`, `edit(id)` (back into the editor), `entries`, `count`.
 *   Render the editor's fields INSIDE <ListEntries list={flow.lists.<key>}> (the
 *   block adds „Hinzufügen“ and the entry list); „Weiter“ on that step takes a
 *   filled editor as one more entry and needs at least one entry.
 *
 *   const flow = useHelferschichtenPlanenFlow({
 *     steps: { veranstaltung: 1, helfer: 2, bezeichnung: 3, beginn: 3, ende: 3, benoetigte_helfer: 3, bemerkung: 3 },
 *     items: { veranstaltung: r => ({ id: r.id, title: fieldText(r, 'titel') }) },
 *   });
 *   <IntentWizardShell forms={flow.forms} draftKey={flow.draftKey} …>
 *     <EntitySelectStep {...flow.picks.veranstaltung.select} {...flow.pick('veranstaltung')} />
 *     <EntitySelectStep {...flow.picks.helfer.select} {...flow.pickMany('helfer')} />
 *     <ListEntries list={flow.lists.helferschichten}><Bound form={flow.forms.helferschichten} name="bezeichnung" /><Bound form={flow.forms.helferschichten} name="beginn" /><Bound form={flow.forms.helferschichten} name="ende" /><Bound form={flow.forms.helferschichten} name="benoetigte_helfer" /><Bound form={flow.forms.helferschichten} name="bemerkung" /></ListEntries>
 *     <StepNav onNext={() => flow.validateStep(n)} />
 *     {!flow.submit.done && <SummaryStep forms={flow.formList} submit={flow.submit} />}
 *     {flow.submit.result && <SuccessStep result={flow.submit.result} forms={flow.formList} submit={flow.submit} />}
 *   </IntentWizardShell>
 */
import { useEffect, useRef, useState } from 'react';
import { readJourneyExtra, writeJourneyExtra } from '@/lib/journey/draft';
import { DOOR_PARENTS, nounOne } from '@/config/plan';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import {
  useStepForm, useJourneySubmit, useRecordSearch,
  fieldText, fieldLookup, fieldLookups, fieldNumber, fieldDate, fieldRef,
  todayIso, nowIso, isEmptyValue, policyFixedValue, withPickPolicy, usePolicyVersion,  type StepForm, type JourneyRecord, type RefContext, type SelectItemLike, type FormValues, type PlanStep, type SummaryItem,} from '@/lib/journey';
import { servicePort } from '@/services/journeyPort';
import { readOnly } from '@/lib/journey/port';
import { pickHint, whereSentence, type PickWhere } from '@/lib/journey/policy';
import { labelOf, optionsOf, type EntityKey } from '@/lib/journey/rules';
import { entityLabel } from '@/lib/journey/rules';

export type HelferschichtenPlanenFieldKey = 'beginn' | 'bemerkung' | 'benoetigte_helfer' | 'bezeichnung' | 'ende' | 'helfer' | 'veranstaltung';

export interface HelferschichtenPlanenForms {
  helferschichten: StepForm<'helferschichten'>;
}

// Alias so the option generics stay readable.
type Key = HelferschichtenPlanenFieldKey;

export interface HelferschichtenPlanenFlowOptions {
  /** field → wizard step that asks it; drives „Ändern“ links and answer chips. */
  steps?: Partial<Record<Key, number>>;
  initial?: Partial<Record<Key, unknown>>;
  messages?: Partial<Record<Key, string>>;
  /** How a search hit reads — the card's title/subtitle/status per pick. */
  items?: {
    veranstaltung?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
    helfer?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
  };
  /** A page-side narrowing per pick, on top of the plan's filter (J-3): the
   *  questions of the picked event, the open ones — `r => fieldRef(r, 'veranstaltung') === eventId`. */
  where?: {
    veranstaltung?: (record: JourneyRecord) => boolean;
    helfer?: (record: JourneyRecord) => boolean;
  };
}

/** One entry of a list the flow creates several records from (`flow.lists.<key>`). */
export interface ListEntry { id: string; values: FormValues; labels: Record<string, string>; rows: SummaryItem[] }

const DEFAULT_STEPS: Record<string, number> = {"beginn": 3, "bemerkung": 3, "benoetigte_helfer": 3, "bezeichnung": 3, "ende": 3, "helfer": 2, "veranstaltung": 1};
/** The door a page of this flow reads through — one stable object, no write on it. */
const flowReadPort = readOnly(servicePort);

export const HELFERSCHICHTENPLANEN_REVIEW_STEP = 4;

function fromPick<T>(pick: { recordOf(id: string): JourneyRecord | undefined }, form: StepForm, field: string, read: (r: JourneyRecord) => T): T | undefined {
  const id = form.get(field);
  const rec = typeof id === 'string' && id ? pick.recordOf(id) : undefined;
  return rec ? read(rec) : undefined;
}
// local calendar day — the ISO-string of a Date is UTC and flips the date in the evening (J-7)
function isoDaysFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Returns T, not Partial<T>: a Record's index signature is already "maybe
// absent", and Partial<Record<string, string>> does not assign to the
// Record<string, string> useStepForm wants (tsc, live 23.09.2026 — eight
// errors, one per hook, caught only in the sandbox build).
function only<T extends Record<string, unknown>>(obj: T | undefined, keys: string[]): T | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out as T;
}

function hasValues(form: StepForm): boolean {
  return form.keys.some(k => !isEmptyValue(form.values[k]));
}

export function useHelferschichtenPlanenFlow(options: HelferschichtenPlanenFlowOptions = {}) {
  const steps = { ...DEFAULT_STEPS, ...(options.steps ?? {}) } as Record<string, number>;
  const helferschichten = useStepForm('helferschichten', {
    fields: ["veranstaltung", "bezeichnung", "beginn", "ende", "benoetigte_helfer", "helfer", "bemerkung"],
    steps: only(steps, ["veranstaltung", "bezeichnung", "beginn", "ende", "benoetigte_helfer", "helfer", "bemerkung"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["veranstaltung", "bezeichnung", "beginn", "ende", "benoetigte_helfer", "helfer", "bemerkung"]),
    messages: only(options.messages as Record<string, string> | undefined, ["veranstaltung", "bezeichnung", "beginn", "ende", "benoetigte_helfer", "helfer", "bemerkung"]),
  });
  const [helferschichtenEntries, setHelferschichtenEntries] = useState<ListEntry[]>(() => readJourneyExtra<ListEntry[]>('helferschichten-planen', 'list:helferschichten') ?? []);
  useEffect(() => { writeJourneyExtra('helferschichten-planen', 'list:helferschichten', helferschichtenEntries.length ? helferschichtenEntries : null); }, [helferschichtenEntries]);
  const forms: HelferschichtenPlanenForms = { helferschichten };
  // the editor of a list is not a record of its own: the review and the success
  // page read the entries (PlanStep.review), never the half-filled editor
  const formList: StepForm[] = [];
  const allForms: StepForm[] = [helferschichten];
  // The owner's rules after the build (intent-policies.json): a fixed value
  // for a field this flow sets itself, a narrower or wider pick — read at
  // render time, so a change works on the running application.
  usePolicyVersion();
  const searches = {
    veranstaltung: useRecordSearch(servicePort, 'veranstaltungen', withPickPolicy('veranstaltung', {
      searchFields: ["titel", "ort"] as never,
      filter: "r.v_status in ['geplant', 'offen_fuer_anmeldung', 'ausgebucht']",
      where: (r: JourneyRecord) => (["geplant", "offen_fuer_anmeldung", "ausgebucht"].includes(fieldLookup(r, "status")?.key ?? '')) && (options.where?.veranstaltung?.(r) ?? true),
      toItem: options.items?.veranstaltung as never,
      claim: 'helferschichten.veranstaltung',
    })),
    helfer: useRecordSearch(servicePort, 'mitglieder', withPickPolicy('helfer', {
      searchFields: ["vorname", "nachname"] as never,
      filter: "r.v_status == 'aktiv'",
      where: (r: JourneyRecord) => ((fieldLookup(r, "status")?.key ?? null) === "aktiv") && (options.where?.helfer?.(r) ?? true),
      toItem: options.items?.helfer as never,
      claim: 'helferschichten.helfer',
    })),
  };
  // Whether a pick offers „Neu anlegen“ is the plan's call: off for the record
  // this flow changes, for multi picks, for a catalogue entity and for an
  // entity with its own flow. The page spreads `.select` and writes no `create=`.
  // what the person sees under the search field: the rule that narrows the
  // pick (the owner's, else the plan's) — and the link that changes it
  const hintFor = (key: string, entity: EntityKey, planned: PickWhere | null) => pickHint(key, planned,
    w => whereSentence(w, f => labelOf(entity, f), (f, v) => optionsOf(entity, f).find(o => o.key === String(v))?.label ?? String(v)),
    `#/verwaltung/anwendung?line=intent:helferschichten-planen:read:${entity}`);
  // the numbers a choice is made with: how many `anmeldungen` point at each card, per `status`
  const [tally_veranstaltung, setTally_veranstaltung] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => {
    let alive = true;
    servicePort.list('anmeldungen').then(rows => {
      const out: Record<string, Record<string, number>> = {};
      for (const r of rows) {
        const id = fieldRef(r, 'veranstaltung');
        const k = fieldLookup(r, 'status')?.key;
        if (!id || !k) continue;
        (out[id] ??= {})[k] = (out[id][k] ?? 0) + 1;
      }
      if (alive) setTally_veranstaltung(out);
    }).catch(() => { /* the cards stay without numbers — the pick itself still works */ });
    return () => { alive = false; };
  }, []);
  const withTally_veranstaltung = <T extends { id: string; stats?: { label: string; value: string | number }[] }>(items: T[]): T[] => items.map(it => ({
    ...it,
    stats: [...optionsOf('anmeldungen', 'status').slice(0, 3).map(o => ({ label: o.label, value: tally_veranstaltung[it.id]?.[o.key] ?? 0 })), ...(it.stats ?? [])],
  }));
  const picks = {
    veranstaltung: { ...searches.veranstaltung, select: { ...searches.veranstaltung.select, items: withTally_veranstaltung(searches.veranstaltung.select.items), create: false as boolean, hint: hintFor('veranstaltung', 'veranstaltungen', {"conditions": [{"field": "status", "op": "in", "value": ["geplant", "offen_fuer_anmeldung", "ausgebucht"]}], "mode": "all"} as PickWhere | null) } },
    helfer: { ...searches.helfer, select: { ...searches.helfer.select, create: false as boolean, hint: hintFor('helfer', 'mitglieder', {"conditions": [{"field": "status", "op": "eq", "value": "aktiv"}], "mode": "all"} as PickWhere | null) } },
  };

  // Lists — several records of one entity in one run („ein paar Termine“): the
  // editor form takes one entry at a time, `add()` validates it and puts it on
  // the list, the plan creates one record per entry (02.11.2026: the wish said
  // several, the flow made exactly one and nobody reported the difference)
  const lists = {
    helferschichten: {
      entries: helferschichtenEntries,
      count: helferschichtenEntries.length,
      label: nounOne('helferschichten', entityLabel('helferschichten')),
      /** Validates the editor and takes its values as one more `helferschichten`; false when a required field is empty. */
      add: (): boolean => {
        if (!helferschichten.validate()) return false;
        const rows = helferschichten.summary().filter(r => r.value !== '—');
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        // the snapshot is taken HERE, never inside the updater: React may run the updater in the
        // next render, after reset() below emptied the editor — and payload() reads the latest
        // values (EF-38), so every entry arrived without its dates (EF-41, Doodle KB 5)
        const values = helferschichten.payload();
        const labels = { ...helferschichten.labels };
        setHelferschichtenEntries(list => [...list, { id, values, labels, rows }]);
        helferschichten.reset();
        return true;
      },
      remove: (id: string) => setHelferschichtenEntries(list => list.filter(e => e.id !== id)),
      /** Takes an entry back into the editor to change it. */
      edit: (id: string) => {
        const e = helferschichtenEntries.find(x => x.id === id);
        if (!e) return;
        setHelferschichtenEntries(list => list.filter(x => x.id !== id));
        helferschichten.reset(e.values, e.labels);
      },
    },
  };
  const plan: PlanStep[] = [
    ...helferschichtenEntries.map((entry, i) => ({
      key: `helferschichten:${entry.id}`, entity: 'helferschichten', label: `${nounOne('helferschichten', entityLabel('helferschichten'))} ${i + 1}`,
      values: (): FormValues => ({
        ...entry.values,
      }),
      // the review lists every entry („1. Termin: …“); „Ändern“ leads back to the list's step
      review: () => entry.rows.map(r => ({ ...r, key: `helferschichten:${entry.id}:${r.key}`, label: `${i + 1}. ${r.label}`, step: steps[r.key] })),
    } as PlanStep)),
  ];

  const submit = useJourneySubmit(servicePort, plan, { draftKey: 'helferschichten-planen', onSuccess: (r) => {
    // EF-51: a created or changed parent record keeps its pair of doors in step (made, closed, reopened)
    for (const [k, rec] of Object.entries(r.records)) {
      const ent = plan.find(s => s.key === k)?.entity;
      if (ent && Object.values(DOOR_PARENTS).some(d => d.entity === ent)) void syncDoorsAfterWrite(ent, rec.id, rec.fields);
    }
  } });

  // A typed field the plan prefills from the picked record (`user:from_pick`),
  // still the person's to change: filled once, only while empty (PV-12)
  const prefillFrom = (pickKey: string, rec: JourneyRecord) => {
    void pickKey; void rec;
  };

  // Opened with `?<field>=<value>` for a field this flow asks — a dashboard
  // link that pre-picks the event, a form that hands the question on (J-2):
  // a typed field takes the value while it is empty (a draft wins), a pick
  // loads the record, takes it into the pick and selects it WITH its name.
  // `initial` with a bare record id gets its name the same way.
  const [linkedParams] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? ''));
  useEffect(() => {
    let on = true;
    const coerce = (form: StepForm, key: string, raw: string): unknown => {
      const kind = form.rules[key]?.kind;
      if (kind === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : raw; }
      if (kind === 'bool') return raw === 'true' || raw === '1' || raw === 'ja';
      return raw;
    };
    {
      const cur = forms.helferschichten.get('veranstaltung');
      const fromLink = linkedParams.get('veranstaltung');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.helferschichten.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('veranstaltungen', id).then(rec => {
        if (!on || !rec) return;
        picks.veranstaltung.adopt(rec);
        const name = picks.veranstaltung.labelOf(rec.id) ?? rec.id;
        (forms.helferschichten.set as (k: string, v: unknown, l?: string) => void)('veranstaltung', rec.id, name);
        prefillFrom('veranstaltung', rec);
      }).catch(() => undefined);
    }
    {
      const cur = forms.helferschichten.get('helfer');
      const fromLink = linkedParams.get('helfer');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.helferschichten.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('mitglieder', id).then(rec => {
        if (!on || !rec) return;
        picks.helfer.adopt(rec);
        const name = picks.helfer.labelOf(rec.id) ?? rec.id;
        forms.helferschichten.remember(rec.id, name);
        (forms.helferschichten.set as (k: string, v: unknown, l?: string) => void)('helfer', [rec.id], name);
      }).catch(() => undefined);
    }
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, []);

  /** Props for a single-record pick step: {...flow.picks.x.select} {...flow.pick('x')} */
  const pick = (field: HelferschichtenPlanenFieldKey) => {
    const owner = allForms.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined; recordOf?(id: string): JourneyRecord | undefined }>)[field];
    return {
      selectedId: (typeof owner.get(field) === 'string' ? (owner.get(field) as string) : null) || null,
      // `field as never` collapsed the conditional SetArgs<E, never> to never and
      // no argument was assignable any more (tsc, live 23.09.2026); widen `set`
      // itself instead — the label stays a required third argument.
      onSelect: (id: string) => {
        (owner.set as (k: string, v: unknown, l?: string) => void)(field, id, search?.labelOf(id));
        const rec = search?.recordOf?.(id);
        if (rec) prefillFrom(field, rec);
      },
    };
  };
  /** Props for a multi-record pick step: {...flow.picks.x.select} {...flow.pickMany('x')} */
  const pickMany = (field: HelferschichtenPlanenFieldKey) => {
    const owner = allForms.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined }>)[field];
    return owner.records(field, id => search?.labelOf(id));
  };
  /** Validate every field the wizard asks in step `n` — for StepNav.onNext. */
  const validateStep = (n: number): boolean =>
    formList.every(f => f.validate(f.keys.filter(k => steps[k] === n)))    // the list's step: a filled editor is taken as one more entry; at least one entry is needed
    && (steps['veranstaltung'] !== n || (hasValues(helferschichten) ? lists.helferschichten.add() : helferschichtenEntries.length > 0 || helferschichten.validate()));
  const reset = () => { submit.reset(); formList.forEach(f => f.reset()); helferschichten.reset(); setHelferschichtenEntries([]); };

  return {
    slug: 'helferschichten-planen' as const,
    draftKey: 'helferschichten-planen' as const,    entity: 'helferschichten' as const,
    form: helferschichten,
    forms, formList, picks, submit, steps, lists,    reviewStep: HELFERSCHICHTENPLANEN_REVIEW_STEP,
    pick, pickMany, validateStep, reset,    // the door the hook reads through — for what it does not own: availability
    // (useOccupancy(flow.port, …)), a count (useRecordCount(flow.port, …)). A page
    // importing servicePort next to the hook fails gate 3 (fewo 05.10.2026: the
    // gate taught useOccupancy(servicePort, …) and forbade servicePort at once)
    // READ ONLY (list, count, get): the hook's submit plan is the one way this flow
    // writes — `flow.port.create` / `.update` do not exist, in the type or at runtime.
    port: flowReadPort,
  };
}

export type HelferschichtenPlanenFlow = ReturnType<typeof useHelferschichtenPlanenFlow>;
