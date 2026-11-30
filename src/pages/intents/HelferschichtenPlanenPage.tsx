/**
 * Helferschichten planen — 4-Schritt-Wizard.
 * Steps: 1) Veranstaltung wählen → 2) Schichten erfassen → 3) Helfer eintragen → 4) Prüfen & anlegen.
 * Reads: veranstaltungen, mitglieder. Writes: helferschichten (one record per Schicht, via flow hook).
 * Composes: IntentWizardShell, EntitySelectStep, ListEntries, Bound, Field, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { ListEntries } from '@/components/blocks/ListEntries';
import { Bound } from '@/components/blocks/Bound';
import { Field } from '@/components/blocks/Field';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldDate } from '@/lib/journey';
import { useHelferschichtenPlanenFlow } from '@/lib/journey/flows/HelferschichtenPlanen';
import { tx } from '@/i18n';

export default function HelferschichtenPlanenPage() {
  const [step, setStep] = useState(1);
  const flow = useHelferschichtenPlanenFlow({
    steps: { veranstaltung: 1, bezeichnung: 2, beginn: 2, ende: 2, benoetigte_helfer: 2, bemerkung: 2, helfer: 3 },
    items: {
      veranstaltung: r => ({
        id: r.id,
        title: fieldText(r, 'titel'),
        subtitle: [fieldDate(r, 'datum'), fieldText(r, 'ort')].filter(Boolean).join(' · '),
      }),
      helfer: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
      }),
    },
  });

  return (
    <IntentWizardShell
      title={tx('Helferschichten planen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Mehrere Helferschichten für eine Veranstaltung planen und Helfer eintragen.'),
        needs: [tx('Die Veranstaltung'), tx('Zeiten der Schichten'), tx('Namen der Helfer')],
      }}
    >
      <WizardStep label={tx('Veranstaltung')} description={tx('Für welche Veranstaltung planst du Schichten?')}>
        <EntitySelectStep {...flow.picks.veranstaltung.select} {...flow.pick('veranstaltung')} searchPlaceholder={tx('Titel oder Ort …')} />
      </WizardStep>
      <WizardStep label={tx('Schichten')} description={tx('Lege eine oder mehrere Schichten mit Zeiten und Bedarf an.')} needs={['veranstaltung']}>
        <ListEntries list={flow.lists.helferschichten}>
          <Bound form={flow.forms.helferschichten} name="bezeichnung" />
          <Bound form={flow.forms.helferschichten} name="beginn" />
          <Bound form={flow.forms.helferschichten} name="ende" />
          <Bound form={flow.forms.helferschichten} name="benoetigte_helfer" />
          <Bound form={flow.forms.helferschichten} name="bemerkung" />
        </ListEntries>
        <StepNav onBack={() => setStep(1)} onNext={() => flow.validateStep(2)} nextStepLabel={tx('Helfer')} />
      </WizardStep>
      <WizardStep label={tx('Helfer')} description={tx('Trage die Mitglieder ein, die helfen.')} needs={['veranstaltung']}>
        <Field form={flow.forms.helferschichten} name="helfer">
          <EntitySelectStep {...flow.picks.helfer.select} {...flow.pickMany('helfer')} avatar="initials" searchPlaceholder={tx('Name suchen …')} />
        </Field>
        <StepNav onBack={() => setStep(2)} onNext={() => flow.validateStep(3)} nextStepLabel={tx('Prüfen')} />
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            whatHappensNext={tx('Für jede Schicht wird ein Eintrag mit der Veranstaltung und den Helfern angelegt.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Weitere Schichten planen'), onClick: () => { flow.reset(); setStep(1); } },
            { label: tx('Veranstaltung anlegen'), href: '#/intents/veranstaltung-anlegen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
