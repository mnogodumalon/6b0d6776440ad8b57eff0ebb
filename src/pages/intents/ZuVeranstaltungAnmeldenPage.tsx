/**
 * Zu Veranstaltung anmelden — 4-Schritt-Wizard.
 * Steps: 1) Veranstaltung wählen → 2) Mitglied wählen → 3) Personenzahl & Bemerkung → 4) Prüfen & anmelden.
 * Ist die Veranstaltung voll, landet die Anmeldung automatisch auf der Warteliste.
 * Reads: veranstaltungen, mitglieder, anmeldungen (Belegung). Writes: anmeldungen.
 * Composes: IntentWizardShell, EntitySelectStep, Bound, BudgetTracker, StepNav, SummaryStep, SuccessStep.
 */
import { useRef, useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { BudgetTracker } from '@/components/blocks/BudgetTracker';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldLookup, fieldNumber, fieldDate, refFilter, useLiveList } from '@/lib/journey';
import { useZuVeranstaltungAnmeldenFlow } from '@/lib/journey/flows/ZuVeranstaltungAnmelden';
import { tx } from '@/i18n';

const OCCUPYING = ['angemeldet', 'teilgenommen'];

export default function ZuVeranstaltungAnmeldenPage() {
  const [step, setStep] = useState(1);
  // The rule for the status needs the current occupancy, which is read after the hook exists.
  const rule = useRef<(personen: number) => string>(() => 'angemeldet');

  const flow = useZuVeranstaltungAnmeldenFlow({
    steps: { veranstaltung: 1, mitglied: 2, anzahl_personen: 3, bemerkung: 3 },
    items: {
      veranstaltung: r => ({
        id: r.id,
        title: fieldText(r, 'titel'),
        subtitle: [fieldDate(r, 'datum'), fieldText(r, 'uhrzeit'), fieldText(r, 'ort')].filter(Boolean).join(' · '),
      }),
      mitglied: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'mitgliedsnummer'),
      }),
    },
    where: {
      mitglied: r => fieldLookup(r, 'status')?.key !== 'ausgetreten',
    },
    initial: { anzahl_personen: 1 },
    compute: {
      status: forms => rule.current(Number(forms.anmeldungen.get('anzahl_personen')) || 0),
    },
  });

  const form = flow.forms.anmeldungen;
  const eventId = (form.get('veranstaltung') as string | null) || null;
  const event = eventId ? flow.picks.veranstaltung.recordOf(eventId) : undefined;
  const maxTeilnehmer = event ? fieldNumber(event, 'max_teilnehmer') : null;

  const belegung = useLiveList(flow.port, 'anmeldungen', {
    intervalMs: 0,
    enabled: Boolean(eventId),
    list: eventId ? { filter: refFilter('veranstaltung', eventId) } : undefined,
  });
  const belegt = eventId
    ? belegung.records
        .filter(a => OCCUPYING.includes(fieldLookup(a, 'status')?.key ?? ''))
        .reduce((sum, a) => sum + (fieldNumber(a, 'anzahl_personen') ?? 0), 0)
    : 0;
  const personen = Number(form.get('anzahl_personen')) || 0;
  const hasMax = maxTeilnehmer !== null && maxTeilnehmer > 0;
  const full = hasMax && belegt + personen > (maxTeilnehmer ?? 0);

  rule.current = p => (hasMax && belegt + p > (maxTeilnehmer ?? 0) ? 'warteliste' : 'angemeldet');

  return (
    <IntentWizardShell
      title={tx('Zu Veranstaltung anmelden')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Melde ein Mitglied zu einer Veranstaltung an — bei voller Veranstaltung kommt es auf die Warteliste.'),
        needs: [tx('Veranstaltung'), tx('Mitglied'), tx('Anzahl Personen')],
      }}
    >
      <WizardStep label={tx('Veranstaltung')} description={tx('Zu welcher Veranstaltung soll die Anmeldung gehen?')}>
        <EntitySelectStep
          {...flow.picks.veranstaltung.select}
          {...flow.pick('veranstaltung')}
          searchPlaceholder={tx('Titel oder Ort …')}
        />
      </WizardStep>

      <WizardStep label={tx('Mitglied')} description={tx('Welches Mitglied meldest du an?')} needs={['veranstaltung']}>
        <EntitySelectStep
          {...flow.picks.mitglied.select}
          {...flow.pick('mitglied')}
          searchPlaceholder={tx('Name oder Mitgliedsnummer …')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Teilnahme')}
        description={tx('Wie viele Personen kommen, und gibt es etwas zu beachten?')}
        needs={['veranstaltung', 'mitglied']}
      >
        <div className="space-y-4">
          {hasMax && (
            <BudgetTracker
              format="count"
              unit={tx('Plätze')}
              budget={maxTeilnehmer ?? 0}
              booked={belegt}
              label={tx('Auslastung der Veranstaltung')}
            />
          )}
          <Bound form={form} name="anzahl_personen" />
          {full && (
            <p className="rounded-xl bg-amber-100 px-3 py-2 text-sm text-amber-800">
              {tx('Die Veranstaltung ist mit dieser Anmeldung voll — sie kommt auf die Warteliste.')}
            </p>
          )}
          <Bound form={form} name="bemerkung" rows={3} />
          <StepNav
            onBack={() => setStep(2)}
            onNext={() => flow.validateStep(3)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[
              {
                key: 'status',
                label: tx('Status'),
                value: full ? tx('Warteliste') : tx('Angemeldet'),
              },
            ]}
            whatHappensNext={tx('Die Anmeldung wird gespeichert; das Datum von heute setzt das System.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Veranstaltung anlegen'), href: '#/intents/veranstaltung-anlegen' },
            { label: tx('Helferschichten planen'), href: '#/intents/helferschichten-planen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
