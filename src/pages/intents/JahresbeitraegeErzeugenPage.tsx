/**
 * Jahresbeiträge erzeugen — 3-Schritt-Wizard.
 * Steps: 1) Jahr und Fälligkeitsdatum festlegen → 2) Mitglieder ohne Beitrag für dieses Jahr prüfen & übernehmen
 *        → 3) Prüfen & Beiträge anlegen.
 * Reads: mitglieder (aktive, via flow.picks.mitglied), abteilungen (Beitragssätze), beitraege (vorhandene des Jahres).
 * Writes: beitraege (je Mitglied genau einer, über die Liste des Flow-Hooks; Status „offen“ setzt der Plan).
 * Composes: IntentWizardShell, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconUsers } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { useLiveList, fieldText, fieldLookup, fieldNumber, fieldRef, type JourneyRecord } from '@/lib/journey';
import { useJahresbeitraegeErzeugenFlow } from '@/lib/journey/flows/JahresbeitraegeErzeugen';
import { formatCurrency } from '@/lib/formatters';
import { tx } from '@/i18n';
import { format } from 'date-fns';

type Bulk = { queue: JourneyRecord[]; i: number; phase: 'fill' | 'add'; year: number; due: string; sig: string };

const nameOf = (m: JourneyRecord) => `${fieldText(m, 'vorname')} ${fieldText(m, 'nachname')}`.trim();

export default function JahresbeitraegeErzeugenPage() {
  const [step, setStep] = useState(1);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [applied, setApplied] = useState<{ sig: string; year: number; due: string } | null>(null);

  // refs let the flow's `compute` rule see the entries / amounts, which exist only after the hook ran
  const entriesRef = useRef<{ id: string; values: Record<string, unknown> }[]>([]);
  const statusRef = useRef<Record<string, string>>({});
  const consumedRef = useRef<Set<string>>(new Set());
  const amountRef = useRef<(m: JourneyRecord) => number | null>(() => null);
  const recordRef = useRef<(id: string) => JourneyRecord | undefined>(() => undefined);

  const flow = useJahresbeitraegeErzeugenFlow({
    steps: { jahr: 1, faellig_am: 1, mitglied: 2 },
    items: {
      mitglied: r => ({ id: r.id, title: nameOf(r), subtitle: fieldText(r, 'mitgliedsnummer') }),
    },
    // one call per plan step, in entry order: take the next entry that is neither done nor already served
    compute: {
      betrag: () => {
        const next = entriesRef.current.find(e => statusRef.current[`beitraege:${e.id}`] !== 'done' && !consumedRef.current.has(e.id));
        if (!next) return null;
        consumedRef.current.add(next.id);
        const rec = recordRef.current(String(next.values.mitglied ?? ''));
        return rec ? amountRef.current(rec) : null;
      },
    },
  });

  const form = flow.forms.beitraege;
  const list = flow.lists.beitraege;
  const abteilungen = useLiveList(flow.port, 'abteilungen', { intervalMs: 0 });

  const amountFor = useMemo(() => {
    const byId = new Map(abteilungen.records.map(a => [a.id, a]));
    return (m: JourneyRecord): number | null => {
      if (fieldLookup(m, 'beitragsklasse')?.key === 'ehrenmitglied') return 0;
      const abt = byId.get(fieldRef(m, 'abteilung') ?? '');
      if (!abt) return null;
      return fieldNumber(abt, fieldLookup(m, 'beitragsklasse')?.key === 'kind' ? 'jahresbeitrag_kinder' : 'jahresbeitrag_erwachsene');
    };
  }, [abteilungen.records]);

  entriesRef.current = list.entries as unknown as { id: string; values: Record<string, unknown> }[];
  statusRef.current = flow.submit.status as Record<string, string>;
  amountRef.current = amountFor;
  recordRef.current = id => flow.picks.mitglied.recordOf(id);
  for (const e of list.entries) if (statusRef.current[`beitraege:${e.id}`] === 'failed') consumedRef.current.delete(e.id);

  // default year: the current one — a prefill, so the editor stays empty after each entry
  useEffect(() => {
    form.prefill('jahr', Number(format(new Date(), 'yyyy')));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  const year = Number(form.get('jahr')) || applied?.year || 0;
  const due = (typeof form.get('faellig_am') === 'string' ? (form.get('faellig_am') as string) : '') || applied?.due || '';

  const existing = useLiveList(flow.port, 'beitraege', {
    intervalMs: 0,
    enabled: year > 0,
    list: { limit: 1000, filter: `r.v_jahr == ${year}` },
  });
  const haveIds = useMemo(() => {
    const s = new Set<string>();
    for (const b of existing.records) if (fieldNumber(b, 'jahr') === year) { const id = fieldRef(b, 'mitglied'); if (id) s.add(id); }
    return s;
  }, [existing.records, year]);

  const eligible = flow.picks.mitglied.records.filter(m => !haveIds.has(m.id));
  const payable = eligible.filter(m => amountFor(m) !== null);
  const unresolved = eligible.length - payable.length;
  const chosen = payable.filter(m => !excluded.has(m.id));
  const total = chosen.reduce((s, m) => s + (amountFor(m) ?? 0), 0);
  const sigOf = (ms: JourneyRecord[], y: number, d: string) => `${y}|${d}|${ms.map(m => m.id).join(',')}`;
  const currentSig = sigOf(chosen, year, due);
  const stale = applied !== null && applied.sig !== currentSig;
  const loadingMembers = flow.picks.mitglied.select.loading || existing.loading || abteilungen.loading;
  const incomplete = (flow.picks.mitglied.select.totalCount ?? 0) > flow.picks.mitglied.records.length;

  // Fill the editor with one member, add it to the list, next — one render per phase so the form state is committed
  useEffect(() => {
    if (!bulk) return;
    if (bulk.i >= bulk.queue.length) {
      setApplied({ sig: bulk.sig, year: bulk.year, due: bulk.due });
      setBulk(null);
      return;
    }
    if (bulk.phase === 'fill') {
      const m = bulk.queue[bulk.i];
      const set = form.set as unknown as (k: string, v: unknown, l?: string) => void;
      set('mitglied', m.id, nameOf(m));
      set('jahr', bulk.year);
      set('faellig_am', bulk.due);
      setBulk({ ...bulk, phase: 'add' });
    } else {
      if (!list.add()) { setBulk(null); return; }
      setBulk({ ...bulk, i: bulk.i + 1, phase: 'fill' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- driven by the phase machine only
  }, [bulk]);

  const applySelection = () => {
    consumedRef.current = new Set();
    for (const e of list.entries) list.remove(e.id);
    setApplied(null);
    setBulk({ queue: chosen, i: 0, phase: 'fill', year, due, sig: currentSig });
  };

  const toggle = (id: string) => setExcluded(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const entryTotal = list.entries.reduce((s, e) => {
    const rec = flow.picks.mitglied.recordOf(String((e as unknown as { values: Record<string, unknown> }).values.mitglied ?? ''));
    return s + (rec ? amountFor(rec) ?? 0 : 0);
  }, 0);

  return (
    <IntentWizardShell
      title={tx('Jahresbeiträge erzeugen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Beiträge für alle aktiven Mitglieder eines Jahres anlegen — je Mitglied genau einen.'),
        needs: [tx('Beitragsjahr'), tx('Fälligkeitsdatum')],
      }}
    >
      <WizardStep label={tx('Jahr')} description={tx('Für welches Jahr sollen die Beiträge erzeugt werden und wann sind sie fällig?')}>
        <div className="space-y-4">
          <Bound form={form} name="jahr" />
          <Bound form={form} name="faellig_am" />
          {applied && (
            <p className="text-sm text-muted-foreground">
              {tx`Zuletzt übernommen: Jahr ${applied.year}, fällig am ${applied.due}. Gib die Werte erneut ein, wenn du etwas ändern willst.`}
            </p>
          )}
          <StepNav onNext={() => flow.validateStep(1)} nextStepLabel={tx('Mitglieder')} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Mitglieder')} description={tx('Diese aktiven Mitglieder haben für das Jahr noch keinen Beitrag.')}>
        {!year || !due ? (
          <StepNav onBack={() => setStep(1)} nextDisabled>
            {tx('Dieser Schritt braucht Jahr und Fälligkeitsdatum aus Schritt 1.')}
          </StepNav>
        ) : (
          <div className="space-y-4">
            {loadingMembers ? (
              <p className="text-sm text-muted-foreground">{tx('Mitglieder werden geladen …')}</p>
            ) : eligible.length === 0 ? (
              <div className="rounded-2xl bg-muted p-5 text-sm">
                <IconUsers size={32} className="mb-2 text-muted-foreground" aria-hidden="true" />
                {tx`Für ${year} haben alle aktiven Mitglieder schon einen Beitrag.`}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {tx`${chosen.length} von ${payable.length} Mitgliedern ausgewählt — Summe ${formatCurrency(total)}`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setExcluded(new Set())}>{tx('Alle')}</Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setExcluded(new Set(payable.map(m => m.id)))}>{tx('Keine')}</Button>
                  </div>
                </div>
                <ul className="max-h-[420px] divide-y divide-border overflow-y-auto rounded-2xl bg-card shadow-lg">
                  {payable.map(m => {
                    const on = !excluded.has(m.id);
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => toggle(m.id)}
                          aria-pressed={on}
                          className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-muted"
                        >
                          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>
                            {on && <IconCheck size={16} aria-hidden="true" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{nameOf(m)}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {fieldText(m, 'mitgliedsnummer')} · {fieldLookup(m, 'beitragsklasse')?.label}
                            </span>
                          </span>
                          <span className="shrink-0 text-sm tabular-nums">{formatCurrency(amountFor(m) ?? 0)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {unresolved > 0 && (
                  <p className="text-sm text-amber-700">
                    {tx`${unresolved} Mitglieder ohne passende Abteilung/Beitragssatz werden übersprungen.`}
                  </p>
                )}
                {incomplete && (
                  <p className="text-sm text-amber-700">{tx('Es werden nicht alle Mitglieder angezeigt — die Liste ist zu groß.')}</p>
                )}
                <Button type="button" onClick={applySelection} disabled={chosen.length === 0 || bulk !== null}>
                  {bulk
                    ? tx`Bereite vor … ${bulk.i} von ${bulk.queue.length}`
                    : tx`${chosen.length} Beiträge übernehmen`}
                </Button>
                {applied && !stale && !bulk && (
                  <p className="text-sm text-emerald-700">
                    {tx`${list.count} Beiträge vorbereitet — Summe ${formatCurrency(entryTotal)}`}
                  </p>
                )}
                {stale && !bulk && (
                  <p className="text-sm text-amber-700">{tx('Die Auswahl hat sich geändert — übernimm sie erneut.')}</p>
                )}
              </>
            )}
            <StepNav
              onBack={() => setStep(1)}
              nextDisabled={bulk !== null}
              onNext={() => {
                if (list.count === 0) return tx('Übernimm zuerst die Mitglieder, für die Beiträge erzeugt werden sollen.');
                if (stale) return tx('Die Auswahl hat sich geändert — übernimm sie erneut.');
                return true;
              }}
              nextStepLabel={tx('Prüfen')}
            />
          </div>
        )}
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[
              { key: 'jahr', label: tx('Jahr'), value: String(applied?.year ?? year) },
              { key: 'faellig', label: tx('Fällig am'), value: applied?.due ?? due },
              { key: 'anzahl', label: tx('Anzahl Beiträge'), value: String(list.count) },
              { key: 'summe', label: tx('Gesamtsumme'), value: formatCurrency(entryTotal) },
              { key: 'status', label: tx('Status'), value: tx('Offen') },
            ]}
            whatHappensNext={tx('Für jedes Mitglied wird ein offener Beitrag angelegt. Zahlungen verbuchst du danach einzeln.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          title={tx('Jahresbeiträge erzeugt')}
          next={[
            { label: tx('Zahlung verbuchen'), href: '#/intents/zahlung-verbuchen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
