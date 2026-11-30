/**
 * Zahlung verbuchen — 3-Schritt-Wizard.
 * Steps: 1) Offenen oder gemahnten Beitrag wählen → 2) Zahlungsart und Zahldatum angeben → 3) Prüfen & als bezahlt speichern.
 * Reads: beitraege (Auswahl, Mitgliedsname über ctx.ref). Writes: beitraege (status=bezahlt, bezahlt_am, zahlungsart — Update).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldNumber, fieldLookup, todayIso } from '@/lib/journey';
import { useZahlungVerbuchenFlow } from '@/lib/journey/flows/ZahlungVerbuchen';
import { tx } from '@/i18n';

export default function ZahlungVerbuchenPage() {
  const [step, setStep] = useState(1);
  const flow = useZahlungVerbuchenFlow({
    steps: { beitraege: 1, bezahlt_am: 2, zahlungsart: 2 },
    initial: { bezahlt_am: todayIso() },
    items: {
      beitraege: (r, ctx) => {
        const betrag = fieldNumber(r, 'betrag');
        const faellig = fieldDate(r, 'faellig_am');
        const jahr = fieldNumber(r, 'jahr');
        const betragText = betrag == null ? '' : `${betrag.toFixed(2).replace('.', ',')} €`;
        const faelligText = faellig ? format(parseISO(faellig), 'dd.MM.yyyy') : '—';
        return {
          id: r.id,
          title: ctx.ref('mitglied') ?? tx('Ohne Mitglied'),
          subtitle: tx`Beitrag ${jahr ?? ''} · ${betragText} · fällig ${faelligText}`,
          status: fieldLookup(r, 'status') ?? undefined,
        };
      },
    },
  });

  return (
    <IntentWizardShell
      title={tx('Zahlung verbuchen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Eine eingegangene Zahlung auf einen Beitrag verbuchen.'),
        needs: [tx('Mitglied bzw. Beitrag'), tx('Zahlungsart'), tx('Zahldatum')],
      }}
    >
      <WizardStep label={tx('Beitrag')} description={tx('Welcher offene oder gemahnte Beitrag wurde bezahlt?')}>
        <EntitySelectStep
          {...flow.picks.beitraege.select}
          {...flow.pick('beitraege')}
          searchPlaceholder={tx('Mitglied suchen …')}
          emptyText={tx('Es gibt keine offenen oder gemahnten Beiträge.')}
        />
      </WizardStep>
      <WizardStep
        label={tx('Zahlung')}
        description={tx('Wie und wann wurde bezahlt?')}
        needs={['beitraege']}
      >
        <div className="space-y-4">
          <Bound form={flow.forms.beitraege} name="zahlungsart" />
          <Bound form={flow.forms.beitraege} name="bezahlt_am" />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Bezahlt') }]}
            whatHappensNext={tx('Der Beitrag gilt danach als bezahlt und taucht nicht mehr bei den offenen Beiträgen auf.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          next={[
            { label: tx('Beiträge mahnen'), href: '#/intents/beitraege-mahnen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
          whatHappensNext={tx('Falls die Zahlung nicht stimmt, nimm sie hier zurück — der Beitrag ist dann wieder offen.')}
        />
      )}
    </IntentWizardShell>
  );
}
