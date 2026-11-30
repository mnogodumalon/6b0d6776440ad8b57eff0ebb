/**
 * useJahresbeitraegeErzeugenFlow — the plumbing of the flow « Jahresbeiträge erzeugen », generated from the plan.
 *
 * Writes `beitraege` SEVERAL times — one record per entry of `flow.lists.beitraege`; the form is the editor of one entry: asks `mitglied`, `jahr`, `faellig_am`; sets `status` itself.
 * The hook OWNS: the form(s) with exactly these fields and the plan's required
 * ingredients, one record search per picked field (columns and filter from
 * the plan), and the submit plan with its fixed and derived values. A page
 * that only calls `flow.submit.run()` cannot write a field the plan does not
 * know — there is no way to spell it.
 *
 * YOU decide what a person notices, through the options:
 *   steps     which wizard step asks which field (default: one step per pick,
 *             then one for the typed fields, then "Prüfen" = step 3)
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
 *   compute   REQUIRED — the plan says these values are computed in the flow
 *             but leaves the rule to you: `betrag` (derived:computed:Jahresbeitrag Erwachsene oder Kinder der Abteilung des Mitglieds je nach Beitragsklasse, bei Ehrenmitglied 0) *
 *   const flow = useJahresbeitraegeErzeugenFlow({
 *     steps: { mitglied: 1, jahr: 2, faellig_am: 2 },
 *     items: { mitglied: r => ({ id: r.id, title: fieldText(r, 'mitgliedsnummer') }) },
 *     compute: { betrag: forms => null },
 *   });
 *   <IntentWizardShell forms={flow.forms} draftKey={flow.draftKey} …>
 *     <EntitySelectStep {...flow.picks.mitglied.select} {...flow.pick('mitglied')} />
 *     <ListEntries list={flow.lists.beitraege}><Bound form={flow.forms.beitraege} name="jahr" /><Bound form={flow.forms.beitraege} name="faellig_am" /></ListEntries>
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

export type JahresbeitraegeErzeugenFieldKey = 'faellig_am' | 'jahr' | 'mitglied';

export interface JahresbeitraegeErzeugenForms {
  beitraege: StepForm<'beitraege'>;
}

// Alias so the option generics stay readable.
type Key = JahresbeitraegeErzeugenFieldKey;

export interface JahresbeitraegeErzeugenFlowOptions {
  /** field → wizard step that asks it; drives „Ändern“ links and answer chips. */
  steps?: Partial<Record<Key, number>>;
  initial?: Partial<Record<Key, unknown>>;
  messages?: Partial<Record<Key, string>>;
  /** How a search hit reads — the card's title/subtitle/status per pick. */
  items?: {
    mitglied?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
  };
  /** A page-side narrowing per pick, on top of the plan's filter (J-3): the
   *  questions of the picked event, the open ones — `r => fieldRef(r, 'veranstaltung') === eventId`. */
  where?: {
    mitglied?: (record: JourneyRecord) => boolean;
  };
  /** The plan computes these in the flow but leaves the rule to the page. */
  compute: {
    betrag: (forms: JahresbeitraegeErzeugenForms) => unknown;   // derived:computed:Jahresbeitrag Erwachsene oder Kinder der Abteilung des Mitglieds je nach Beitragsklasse, bei Ehrenmitglied 0
  };
}

/** One entry of a list the flow creates several records from (`flow.lists.<key>`). */
export interface ListEntry { id: string; values: FormValues; labels: Record<string, string>; rows: SummaryItem[] }

const DEFAULT_STEPS: Record<string, number> = {"faellig_am": 2, "jahr": 2, "mitglied": 1};
/** The door a page of this flow reads through — one stable object, no write on it. */
const flowReadPort = readOnly(servicePort);

export const JAHRESBEITRAEGEERZEUGEN_REVIEW_STEP = 3;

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

export function useJahresbeitraegeErzeugenFlow(options: JahresbeitraegeErzeugenFlowOptions) {
  const steps = { ...DEFAULT_STEPS, ...(options.steps ?? {}) } as Record<string, number>;
  const beitraege = useStepForm('beitraege', {
    fields: ["mitglied", "jahr", "faellig_am"],
    steps: only(steps, ["mitglied", "jahr", "faellig_am"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["mitglied", "jahr", "faellig_am"]),
    messages: only(options.messages as Record<string, string> | undefined, ["mitglied", "jahr", "faellig_am"]),
  });
  const [beitraegeEntries, setBeitraegeEntries] = useState<ListEntry[]>(() => readJourneyExtra<ListEntry[]>('jahresbeitraege-erzeugen', 'list:beitraege') ?? []);
  useEffect(() => { writeJourneyExtra('jahresbeitraege-erzeugen', 'list:beitraege', beitraegeEntries.length ? beitraegeEntries : null); }, [beitraegeEntries]);
  const forms: JahresbeitraegeErzeugenForms = { beitraege };
  // the editor of a list is not a record of its own: the review and the success
  // page read the entries (PlanStep.review), never the half-filled editor
  const formList: StepForm[] = [];
  const allForms: StepForm[] = [beitraege];
  // The owner's rules after the build (intent-policies.json): a fixed value
  // for a field this flow sets itself, a narrower or wider pick — read at
  // render time, so a change works on the running application.
  usePolicyVersion();
  const searches = {
    mitglied: useRecordSearch(servicePort, 'mitglieder', withPickPolicy('mitglied', {
      searchFields: ["mitgliedsnummer", "vorname", "nachname"] as never,
      filter: "r.v_status == 'aktiv'",
      where: (r: JourneyRecord) => ((fieldLookup(r, "status")?.key ?? null) === "aktiv") && (options.where?.mitglied?.(r) ?? true),
      toItem: options.items?.mitglied as never,
      claim: 'beitraege.mitglied',
    })),
  };
  // Whether a pick offers „Neu anlegen“ is the plan's call: off for the record
  // this flow changes, for multi picks, for a catalogue entity and for an
  // entity with its own flow. The page spreads `.select` and writes no `create=`.
  // what the person sees under the search field: the rule that narrows the
  // pick (the owner's, else the plan's) — and the link that changes it
  const hintFor = (key: string, entity: EntityKey, planned: PickWhere | null) => pickHint(key, planned,
    w => whereSentence(w, f => labelOf(entity, f), (f, v) => optionsOf(entity, f).find(o => o.key === String(v))?.label ?? String(v)),
    `#/verwaltung/anwendung?line=intent:jahresbeitraege-erzeugen:read:${entity}`);
  // a fixed value the flow sets itself, as a review row with the link that changes it
  const setting = (entity: EntityKey, field: string, value: unknown): SummaryItem => ({
    key: `setting:${entity}.${field}`, label: labelOf(entity, field),
    value: optionsOf(entity, field).find(o => o.key === String(value))?.label ?? String(value ?? ''),
    href: `#/verwaltung/anwendung?line=intent:jahresbeitraege-erzeugen:write:${entity}.${field}`,
  });
  const picks = {
    mitglied: { ...searches.mitglied, select: { ...searches.mitglied.select, create: true as boolean, hint: hintFor('mitglied', 'mitglieder', {"conditions": [{"field": "status", "op": "eq", "value": "aktiv"}], "mode": "all"} as PickWhere | null) } },
  };

  // Lists — several records of one entity in one run („ein paar Termine“): the
  // editor form takes one entry at a time, `add()` validates it and puts it on
  // the list, the plan creates one record per entry (02.11.2026: the wish said
  // several, the flow made exactly one and nobody reported the difference)
  const lists = {
    beitraege: {
      entries: beitraegeEntries,
      count: beitraegeEntries.length,
      label: nounOne('beitraege', entityLabel('beitraege')),
      /** Validates the editor and takes its values as one more `beitraege`; false when a required field is empty. */
      add: (): boolean => {
        if (!beitraege.validate()) return false;
        const rows = beitraege.summary().filter(r => r.value !== '—');
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        // the snapshot is taken HERE, never inside the updater: React may run the updater in the
        // next render, after reset() below emptied the editor — and payload() reads the latest
        // values (EF-38), so every entry arrived without its dates (EF-41, Doodle KB 5)
        const values = beitraege.payload();
        const labels = { ...beitraege.labels };
        setBeitraegeEntries(list => [...list, { id, values, labels, rows }]);
        beitraege.reset();
        return true;
      },
      remove: (id: string) => setBeitraegeEntries(list => list.filter(e => e.id !== id)),
      /** Takes an entry back into the editor to change it. */
      edit: (id: string) => {
        const e = beitraegeEntries.find(x => x.id === id);
        if (!e) return;
        setBeitraegeEntries(list => list.filter(x => x.id !== id));
        beitraege.reset(e.values, e.labels);
      },
    },
  };
  const plan: PlanStep[] = [
    ...beitraegeEntries.map((entry, i) => ({
      key: `beitraege:${entry.id}`, entity: 'beitraege', label: `${nounOne('beitraege', entityLabel('beitraege'))} ${i + 1}`,
      values: (): FormValues => ({
        ...entry.values,
        status: policyFixedValue('beitraege', 'status') ?? "offen",
        betrag: options.compute.betrag(forms),
      }),
      // the review lists every entry („1. Termin: …“); „Ändern“ leads back to the list's step
      review: () => entry.rows.map(r => ({ ...r, key: `beitraege:${entry.id}:${r.key}`, label: `${i + 1}. ${r.label}`, step: steps[r.key] })),
    } as PlanStep)),
  ];

  const submit = useJourneySubmit(servicePort, plan, { draftKey: 'jahresbeitraege-erzeugen', onSuccess: (r) => {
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
      const cur = forms.beitraege.get('mitglied');
      const fromLink = linkedParams.get('mitglied');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.beitraege.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('mitglieder', id).then(rec => {
        if (!on || !rec) return;
        picks.mitglied.adopt(rec);
        const name = picks.mitglied.labelOf(rec.id) ?? rec.id;
        (forms.beitraege.set as (k: string, v: unknown, l?: string) => void)('mitglied', rec.id, name);
        prefillFrom('mitglied', rec);
      }).catch(() => undefined);
    }
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, []);

  /** Props for a single-record pick step: {...flow.picks.x.select} {...flow.pick('x')} */
  const pick = (field: JahresbeitraegeErzeugenFieldKey) => {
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
  const pickMany = (field: JahresbeitraegeErzeugenFieldKey) => {
    const owner = allForms.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined }>)[field];
    return owner.records(field, id => search?.labelOf(id));
  };
  /** Validate every field the wizard asks in step `n` — for StepNav.onNext. */
  const validateStep = (n: number): boolean =>
    formList.every(f => f.validate(f.keys.filter(k => steps[k] === n)))    // the list's step: a filled editor is taken as one more entry; at least one entry is needed
    && (steps['mitglied'] !== n || (hasValues(beitraege) ? lists.beitraege.add() : beitraegeEntries.length > 0 || beitraege.validate()));
  const reset = () => { submit.reset(); formList.forEach(f => f.reset()); beitraege.reset(); setBeitraegeEntries([]); };

  return {
    slug: 'jahresbeitraege-erzeugen' as const,
    draftKey: 'jahresbeitraege-erzeugen' as const,    entity: 'beitraege' as const,
    form: beitraege,
    forms, formList, picks, submit, steps, lists,    reviewStep: JAHRESBEITRAEGEERZEUGEN_REVIEW_STEP,
    pick, pickMany, validateStep, reset,    // the door the hook reads through — for what it does not own: availability
    // (useOccupancy(flow.port, …)), a count (useRecordCount(flow.port, …)). A page
    // importing servicePort next to the hook fails gate 3 (fewo 05.10.2026: the
    // gate taught useOccupancy(servicePort, …) and forbade servicePort at once)
    // READ ONLY (list, count, get): the hook's submit plan is the one way this flow
    // writes — `flow.port.create` / `.update` do not exist, in the type or at runtime.
    port: flowReadPort,
  };
}

export type JahresbeitraegeErzeugenFlow = ReturnType<typeof useJahresbeitraegeErzeugenFlow>;
