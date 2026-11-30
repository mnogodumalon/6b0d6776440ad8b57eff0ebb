/**
 * Beiträge mahnen — 2-Schritt-Wizard für den Kassenwart.
 * Steps: 1) Überfälligen offenen Beitrag wählen → 2) Prüfen & auf „gemahnt“ setzen.
 * Reads: beitraege (überfällig + offen), mitglieder (Name über ctx.ref). Writes: beitraege.status (updateBeitraegeEntry via Hook).
 * Composes: IntentWizardShell, EntitySelectStep, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldLookup, fieldNumber, fieldText, todayIso } from '@/lib/journey';
import { useBeitraegeMahnenFlow } from '@/lib/journey/flows/BeitraegeMahnen';
import { tx } from '@/i18n';

function euro(n: number | null): string {
  return n == null ? '—' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

export default function BeitraegeMahnenPage() {
  const [step, setStep] = useState(1);
  const flow = useBeitraegeMahnenFlow({
    steps: { beitraege: 1 },
    where: {
      beitraege: r => {
        const due = fieldDate(r, 'faellig_am');
        return fieldLookup(r, 'status')?.key === 'offen' && !!due && due < todayIso();
      },
    },
    items: {
      beitraege: (r, ctx) => {
        const due = fieldDate(r, 'faellig_am');
        const jahr = fieldNumber(r, 'jahr');
        return {
          id: r.id,
          title: ctx.ref('mitglied') ?? tx('Ohne Mitglied'),
          subtitle: tx`Beitrag ${jahr ?? '?'} · ${euro(fieldNumber(r, 'betrag'))} · fällig seit ${due ? format(parseISO(due), 'dd.MM.yyyy') : '—'}`,
          status: fieldText(r, 'status') || undefined,
        };
      },
    },
  });

  return (
    <IntentWizardShell
      title={tx('Beiträge mahnen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Überfällige offene Beiträge auf „gemahnt“ setzen.'),
        needs: [tx('Überfälliger, noch offener Beitrag')],
      }}
    >
      <WizardStep label={tx('Beitrag')} description={tx('Welcher überfällige Beitrag soll gemahnt werden?')}>
        <EntitySelectStep
          {...flow.picks.beitraege.select}
          {...flow.pick('beitraege')}
          searchPlaceholder={tx('Beitrag suchen …')}
          emptyText={tx('Aktuell ist kein offener Beitrag überfällig.')}
        />
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'neuer_status', label: tx('Neuer Status'), value: tx('Gemahnt') }]}
            whatHappensNext={tx('Der Beitrag steht danach als „gemahnt“ in der Beitragsliste.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          actions={{ copy: false, print: false }}
          whatHappensNext={tx('Mit „Mahnung zurücknehmen“ wird der Status wieder auf „offen“ gesetzt.')}
          next={[
            { label: tx('Zahlung verbuchen'), href: '#/intents/zahlung-verbuchen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
