/**
 * useZuVeranstaltungAnmeldenFlow — the plumbing of the flow « Zu Veranstaltung anmelden », generated from the plan.
 *
 * Writes `anmeldungen`: asks `veranstaltung`, `mitglied`, `anzahl_personen`, `bemerkung`; sets `angemeldet_am` itself.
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
 *   compute   REQUIRED — the plan says these values are computed in the flow
 *             but leaves the rule to you: `status` (derived:computed:Warteliste, wenn die angemeldeten Personen plus diese Anmeldung die maximale Teilnehmerzahl übersteigen, sonst angemeldet) *
 *   const flow = useZuVeranstaltungAnmeldenFlow({
 *     steps: { veranstaltung: 1, mitglied: 2, anzahl_personen: 3, bemerkung: 3 },
 *     items: { veranstaltung: r => ({ id: r.id, title: fieldText(r, 'titel') }) },
 *     compute: { status: forms => null },
 *   });
 *   <IntentWizardShell forms={flow.forms} draftKey={flow.draftKey} …>
 *     <EntitySelectStep {...flow.picks.veranstaltung.select} {...flow.pick('veranstaltung')} />
 *     <EntitySelectStep {...flow.picks.mitglied.select} {...flow.pick('mitglied')} />
 *     <Bound form={flow.forms.anmeldungen} name="anzahl_personen" />
 *     <Bound form={flow.forms.anmeldungen} name="bemerkung" />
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
  todayIso, nowIso, isEmptyValue, policyFixedValue, withPickPolicy, usePolicyVersion,  type StepForm, type JourneyRecord, type RefContext, type SelectItemLike, type FormValues, type PlanStep,} from '@/lib/journey';
import { servicePort } from '@/services/journeyPort';
import { readOnly } from '@/lib/journey/port';
import { pickHint, whereSentence, type PickWhere } from '@/lib/journey/policy';
import { labelOf, optionsOf, type EntityKey } from '@/lib/journey/rules';
import { entityLabel } from '@/lib/journey/rules';

export type ZuVeranstaltungAnmeldenFieldKey = 'anzahl_personen' | 'bemerkung' | 'mitglied' | 'veranstaltung';

export interface ZuVeranstaltungAnmeldenForms {
  anmeldungen: StepForm<'anmeldungen'>;
}

// Alias so the option generics stay readable.
type Key = ZuVeranstaltungAnmeldenFieldKey;

export interface ZuVeranstaltungAnmeldenFlowOptions {
  /** field → wizard step that asks it; drives „Ändern“ links and answer chips. */
  steps?: Partial<Record<Key, number>>;
  initial?: Partial<Record<Key, unknown>>;
  messages?: Partial<Record<Key, string>>;
  /** How a search hit reads — the card's title/subtitle/status per pick. */
  items?: {
    veranstaltung?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
    mitglied?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
  };
  /** A page-side narrowing per pick, on top of the plan's filter (J-3): the
   *  questions of the picked event, the open ones — `r => fieldRef(r, 'veranstaltung') === eventId`. */
  where?: {
    veranstaltung?: (record: JourneyRecord) => boolean;
    mitglied?: (record: JourneyRecord) => boolean;
  };
  /** The plan computes these in the flow but leaves the rule to the page. */
  compute: {
    status: (forms: ZuVeranstaltungAnmeldenForms) => unknown;   // derived:computed:Warteliste, wenn die angemeldeten Personen plus diese Anmeldung die maximale Teilnehmerzahl übersteigen, sonst angemeldet
  };
}

const DEFAULT_STEPS: Record<string, number> = {"anzahl_personen": 3, "bemerkung": 3, "mitglied": 2, "veranstaltung": 1};
/** The door a page of this flow reads through — one stable object, no write on it. */
const flowReadPort = readOnly(servicePort);

export const ZUVERANSTALTUNGANMELDEN_REVIEW_STEP = 4;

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

export function useZuVeranstaltungAnmeldenFlow(options: ZuVeranstaltungAnmeldenFlowOptions) {
  const steps = { ...DEFAULT_STEPS, ...(options.steps ?? {}) } as Record<string, number>;
  const anmeldungen = useStepForm('anmeldungen', {
    fields: ["veranstaltung", "mitglied", "anzahl_personen", "bemerkung"],
    steps: only(steps, ["veranstaltung", "mitglied", "anzahl_personen", "bemerkung"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["veranstaltung", "mitglied", "anzahl_personen", "bemerkung"]),
    messages: only(options.messages as Record<string, string> | undefined, ["veranstaltung", "mitglied", "anzahl_personen", "bemerkung"]),
  });
  const forms: ZuVeranstaltungAnmeldenForms = { anmeldungen };
  // the editor of a list is not a record of its own: the review and the success
  // page read the entries (PlanStep.review), never the half-filled editor
  const formList: StepForm[] = [anmeldungen];
  // The owner's rules after the build (intent-policies.json): a fixed value
  // for a field this flow sets itself, a narrower or wider pick — read at
  // render time, so a change works on the running application.
  usePolicyVersion();
  const searches = {
    veranstaltung: useRecordSearch(servicePort, 'veranstaltungen', withPickPolicy('veranstaltung', {
      searchFields: ["titel", "uhrzeit", "ort"] as never,
      filter: "r.v_status == 'offen_fuer_anmeldung'",
      where: (r: JourneyRecord) => ((fieldLookup(r, "status")?.key ?? null) === "offen_fuer_anmeldung") && (options.where?.veranstaltung?.(r) ?? true),
      toItem: options.items?.veranstaltung as never,
      claim: 'anmeldungen.veranstaltung',
    })),
    mitglied: useRecordSearch(servicePort, 'mitglieder', withPickPolicy('mitglied', {
      searchFields: ["vorname", "nachname"] as never,
      where: options.where?.mitglied,
      toItem: options.items?.mitglied as never,
      claim: 'anmeldungen.mitglied',
    })),
  };
  // Whether a pick offers „Neu anlegen“ is the plan's call: off for the record
  // this flow changes, for multi picks, for a catalogue entity and for an
  // entity with its own flow. The page spreads `.select` and writes no `create=`.
  // what the person sees under the search field: the rule that narrows the
  // pick (the owner's, else the plan's) — and the link that changes it
  const hintFor = (key: string, entity: EntityKey, planned: PickWhere | null) => pickHint(key, planned,
    w => whereSentence(w, f => labelOf(entity, f), (f, v) => optionsOf(entity, f).find(o => o.key === String(v))?.label ?? String(v)),
    `#/verwaltung/anwendung?line=intent:zu-veranstaltung-anmelden:read:${entity}`);
  const picks = {
    veranstaltung: { ...searches.veranstaltung, select: { ...searches.veranstaltung.select, create: false as boolean, hint: hintFor('veranstaltung', 'veranstaltungen', {"conditions": [{"field": "status", "op": "eq", "value": "offen_fuer_anmeldung"}], "mode": "all"} as PickWhere | null) } },
    mitglied: { ...searches.mitglied, select: { ...searches.mitglied.select, create: true as boolean, hint: hintFor('mitglied', 'mitglieder', null as PickWhere | null) } },
  };

  const plan: PlanStep[] = [
    {
      key: 'anmeldungen', entity: 'anmeldungen', form: anmeldungen, label: nounOne('anmeldungen', entityLabel('anmeldungen')), primary: true,
      values: (): FormValues => ({
        angemeldet_am: policyFixedValue('anmeldungen', 'angemeldet_am') ?? todayIso(),
        status: options.compute.status(forms),
      }),

      // the planner's assumptions that first act here — shown once with „Passt“ / „ändern“
      notices: () => [{"assumed": "nicht gesperrt", "id": "anmeldeschluss-pruefen", "question": "Gilt der Anmeldeschluss bei der Anmeldung?"}],
    },
  ];

  const submit = useJourneySubmit(servicePort, plan, { draftKey: 'zu-veranstaltung-anmelden', onSuccess: (r) => {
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
    { const v = linkedParams.get('anzahl_personen'); if (v !== null && isEmptyValue(anmeldungen.get('anzahl_personen'))) (anmeldungen.set as (k: string, v: unknown) => void)('anzahl_personen', coerce(anmeldungen, 'anzahl_personen', v)); }
    { const v = linkedParams.get('bemerkung'); if (v !== null && isEmptyValue(anmeldungen.get('bemerkung'))) (anmeldungen.set as (k: string, v: unknown) => void)('bemerkung', coerce(anmeldungen, 'bemerkung', v)); }
    {
      const cur = forms.anmeldungen.get('veranstaltung');
      const fromLink = linkedParams.get('veranstaltung');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.anmeldungen.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('veranstaltungen', id).then(rec => {
        if (!on || !rec) return;
        picks.veranstaltung.adopt(rec);
        const name = picks.veranstaltung.labelOf(rec.id) ?? rec.id;
        (forms.anmeldungen.set as (k: string, v: unknown, l?: string) => void)('veranstaltung', rec.id, name);
        prefillFrom('veranstaltung', rec);
      }).catch(() => undefined);
    }
    {
      const cur = forms.anmeldungen.get('mitglied');
      const fromLink = linkedParams.get('mitglied');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.anmeldungen.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('mitglieder', id).then(rec => {
        if (!on || !rec) return;
        picks.mitglied.adopt(rec);
        const name = picks.mitglied.labelOf(rec.id) ?? rec.id;
        (forms.anmeldungen.set as (k: string, v: unknown, l?: string) => void)('mitglied', rec.id, name);
        prefillFrom('mitglied', rec);
      }).catch(() => undefined);
    }
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, []);

  /** Props for a single-record pick step: {...flow.picks.x.select} {...flow.pick('x')} */
  const pick = (field: ZuVeranstaltungAnmeldenFieldKey) => {
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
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
  const pickMany = (field: ZuVeranstaltungAnmeldenFieldKey) => {
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined }>)[field];
    return owner.records(field, id => search?.labelOf(id));
  };
  /** Validate every field the wizard asks in step `n` — for StepNav.onNext. */
  const validateStep = (n: number): boolean =>
    formList.every(f => f.validate(f.keys.filter(k => steps[k] === n)));
  const reset = () => { submit.reset(); formList.forEach(f => f.reset()); };

  return {
    slug: 'zu-veranstaltung-anmelden' as const,
    draftKey: 'zu-veranstaltung-anmelden' as const,    entity: 'anmeldungen' as const,
    form: anmeldungen,
    forms, formList, picks, submit, steps,    reviewStep: ZUVERANSTALTUNGANMELDEN_REVIEW_STEP,
    pick, pickMany, validateStep, reset,    // the door the hook reads through — for what it does not own: availability
    // (useOccupancy(flow.port, …)), a count (useRecordCount(flow.port, …)). A page
    // importing servicePort next to the hook fails gate 3 (fewo 05.10.2026: the
    // gate taught useOccupancy(servicePort, …) and forbade servicePort at once)
    // READ ONLY (list, count, get): the hook's submit plan is the one way this flow
    // writes — `flow.port.create` / `.update` do not exist, in the type or at runtime.
    port: flowReadPort,
  };
}

export type ZuVeranstaltungAnmeldenFlow = ReturnType<typeof useZuVeranstaltungAnmeldenFlow>;
