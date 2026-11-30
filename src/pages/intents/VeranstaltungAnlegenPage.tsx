/**
 * Veranstaltung anlegen — 3-Schritt-Wizard.
 * Steps: 1) Titel, Datum, Uhrzeit und Ort erfassen → 2) Optional Abteilung, Teilnehmer, Anmeldeschluss, Kosten → 3) Prüfen & Status festlegen (Anlegen).
 * Reads: abteilungen. Writes: veranstaltungen (über flow.submit, Status je nach gewähltem Abschluss-Button).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldLookup, fieldText } from '@/lib/journey';
import { useVeranstaltungAnlegenFlow } from '@/lib/journey/flows/VeranstaltungAnlegen';
import { tx } from '@/i18n';

export default function VeranstaltungAnlegenPage() {
  const [step, setStep] = useState(1);
  const flow = useVeranstaltungAnlegenFlow({
    steps: {
      titel: 1, beschreibung: 1, datum: 1, uhrzeit: 1, ort: 1,
      abteilung: 2, max_teilnehmer: 2, anmeldeschluss: 2, kostenbeitrag: 2,
    },
    items: {
      abteilung: r => ({
        id: r.id,
        title: fieldLookup(r, 'name')?.label ?? fieldText(r, 'name'),
      }),
    },
  });

  const form = flow.forms.veranstaltungen;

  return (
    <IntentWizardShell
      title={tx('Veranstaltung anlegen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Lege eine Veranstaltung für den ganzen Verein oder eine Abteilung an.'),
        needs: [tx('Titel, Datum und Ort'), tx('Optional: Abteilung, Teilnehmerzahl und Kosten')],
      }}
    >
      <WizardStep label={tx('Grunddaten')} description={tx('Wie heißt die Veranstaltung, wann und wo findet sie statt?')}>
        <div className="space-y-4">
          <Bound form={form} name="titel" />
          <Bound form={form} name="beschreibung" rows={3} />
          <Bound form={form} name="datum" />
          <Bound form={form} name="uhrzeit" placeholder={tx('z. B. 18:30')} />
          <Bound form={form} name="ort" />
          <StepNav hideBack onNext={() => flow.validateStep(1)} nextStepLabel={tx('Details')} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Details')} description={tx('Ohne Abteilung gilt die Veranstaltung für den ganzen Verein.')}>
        <div className="space-y-6">
          <EntitySelectStep
            {...flow.picks.abteilung.select}
            {...flow.pick('abteilung')}
            searchPlaceholder={tx('Abteilung suchen …')}
          />
          <Bound form={form} name="max_teilnehmer" />
          <Bound form={form} name="anmeldeschluss" />
          <Bound form={form} name="kostenbeitrag" hint={tx('In Euro, z. B. 12,50')} />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')} description={tx('Wähle, ob die Veranstaltung nur geplant oder schon für Anmeldungen offen ist.')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            variants={flow.actions}
            whatHappensNext={tx('Der Status wird mit dem gewählten Button gesetzt. Anmeldungen sind nur bei „offen für Anmeldung“ möglich.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Helferschichten planen'), href: '#/intents/helferschichten-planen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
