import { useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import { IconAlertTriangle, IconCalendarPlus, IconCoin, IconUsersGroup, IconHourglass, IconCalendarEvent, IconHeartHandshake } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor, countOf } from '@/config/plan';
import { lookupKey, formatDate, formatCurrency } from '@/lib/formatters';
import { tx, appLabel, dateFnsLocale } from '@/i18n';
import { useClock, gruss, namen } from '@/lib/polish';
import { extractRecordId } from '@/services/livingAppsService';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { WorkList } from '@/components/WorkList';
import { HeroBanner } from '@/components/HeroBanner';
import { Button } from '@/components/ui/button';
import { CalendarWidget, type CalendarEvent } from '@/components/widgets/CalendarWidget';

// Analyse: Zeitbezogene Daten (Veranstaltungen, Schichten) → CalendarWidget als Hauptfläche (read-only, Änderungen laufen über
// Flows/Dialoge). Hero = überfällige Beiträge; darunter drei Arbeitslisten (Beiträge, Schichten, Warteliste).
// Layout: variant="wide" + StatStrip; mobil Liste vor Kalender (DashboardGrid).
const goto = (hash: string) => { window.location.hash = hash; };

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { beitraege, veranstaltungen, anmeldungen, helferschichten } = data;

  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'beitraege') return undefined;
      const st = lookupKey(top.record.fields.status);
      if (st === 'bezahlt' || st === 'erlassen') return undefined;
      const go = flowActionFor('beitraege', 'status', top.record.record_id, 'bezahlt');
      return go ? { label: tx('Zahlung verbuchen'), onClick: go } : undefined;
    },
  });
  const enrichedBeitraege = crud.enriched.beitraege;
  const enrichedVeranstaltungen = crud.enriched.veranstaltungen;
  const enrichedAnmeldungen = crud.enriched.anmeldungen;
  const enrichedHelferschichten = crud.enriched.helferschichten;

  const clock = useClock();
  const today = format(clock, 'yyyy-MM-dd');

  // Beiträge: offen oder gemahnt, nach Fälligkeit
  const openFees = useMemo(() => enrichedBeitraege
    .filter(b => { const s = lookupKey(b.fields.status); return s === 'offen' || s === 'gemahnt'; })
    .sort((a, b) => (a.fields.faellig_am ?? '9999').localeCompare(b.fields.faellig_am ?? '9999')), [enrichedBeitraege]);
  const overdue = openFees.filter(b => (b.fields.faellig_am ?? '9999').slice(0, 10) < today);
  const overdueToRemind = overdue.filter(b => lookupKey(b.fields.status) === 'offen');
  const openSum = openFees.reduce((s, b) => s + (b.fields.betrag ?? 0), 0);

  // Belegung pro Veranstaltung
  const taken = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of anmeldungen) {
      if (lookupKey(a.fields.status) !== 'angemeldet') continue;
      const id = extractRecordId(a.fields.veranstaltung);
      if (id) m.set(id, (m.get(id) ?? 0) + (a.fields.anzahl_personen ?? 1));
    }
    return m;
  }, [anmeldungen]);

  const waitlist = enrichedAnmeldungen
    .filter(a => lookupKey(a.fields.status) === 'warteliste')
    .sort((a, b) => (a.fields.angemeldet_am ?? '').localeCompare(b.fields.angemeldet_am ?? ''));

  const shifts = useMemo(() => enrichedHelferschichten.map(s => {
    const need = s.fields.benoetigte_helfer ?? 0;
    const have = s.fields.helfer?.length ?? 0;
    return { s, missing: Math.max(0, need - have), need, have };
  }), [enrichedHelferschichten]);
  const understaffed = shifts
    .filter(x => x.missing > 0 && (x.s.fields.beginn ?? '').slice(0, 10) >= today)
    .sort((a, b) => (a.s.fields.beginn ?? '').localeCompare(b.s.fields.beginn ?? ''));
  const missingTotal = understaffed.reduce((n, x) => n + x.missing, 0);

  const upcoming = enrichedVeranstaltungen
    .filter(v => (v.fields.datum ?? '').slice(0, 10) >= today && lookupKey(v.fields.status) !== 'abgesagt')
    .sort((a, b) => (a.fields.datum ?? '').localeCompare(b.fields.datum ?? ''));

  const events: CalendarEvent[] = useMemo(() => {
    const out: CalendarEvent[] = [];
    for (const v of enrichedVeranstaltungen) {
      const d = (v.fields.datum ?? '').slice(0, 10);
      if (!d) continue;
      const m = /^(\d{1,2}):(\d{2})/.exec(v.fields.uhrzeit ?? '');
      const start = m ? `${d}T${m[1].padStart(2, '0')}:${m[2]}` : d;
      const max = v.fields.max_teilnehmer;
      const used = taken.get(v.record_id) ?? 0;
      const st = lookupKey(v.fields.status);
      const full = st === 'ausgebucht' || (max != null && used >= max);
      out.push({
        id: `veranstaltung:${v.record_id}`,
        start,
        allDay: !m,
        title: v.fields.titel ?? tx('Veranstaltung'),
        subtitle: max != null ? tx`${used} von ${max} Plätzen` : undefined,
        tone: st === 'abgesagt' ? 'destructive' : full ? 'warning' : st === 'durchgefuehrt' ? 'default' : 'primary',
      });
    }
    for (const x of shifts) {
      const b = (x.s.fields.beginn ?? '').slice(0, 16);
      if (!b) continue;
      out.push({
        id: `schicht:${x.s.record_id}`,
        start: b,
        end: x.s.fields.ende ? x.s.fields.ende.slice(0, 16) : undefined,
        title: x.s.fields.bezeichnung ?? tx('Helferschicht'),
        subtitle: tx`${x.have} von ${x.need} Helfern`,
        tone: x.missing > 0 ? 'destructive' : 'success',
      });
    }
    return out;
  }, [enrichedVeranstaltungen, shifts, taken]);

  const onEventClick = (ev: CalendarEvent) => {
    const [kind, id] = ev.id.split(':');
    if (kind === 'veranstaltung') { const r = enrichedVeranstaltungen.find(x => x.record_id === id); if (r) crud.veranstaltungen.openDetail(r); }
    else { const r = enrichedHelferschichten.find(x => x.record_id === id); if (r) crud.helferschichten.openDetail(r); }
  };

  // Ein gemeinsamer Weg für "nächster Schritt" bei Beiträgen (Hero + Liste → Flow)
  const feeAction = (b: (typeof openFees)[number]) => {
    const remind = lookupKey(b.fields.status) === 'offen' && (b.fields.faellig_am ?? '9999').slice(0, 10) < today;
    const go = flowActionFor('beitraege', 'status', b.record_id, remind ? 'gemahnt' : 'bezahlt');
    return go ? { label: remind ? tx('Mahnen') : tx('Zahlung'), onClick: go } : undefined;
  };

  const dateLabel = (d?: string) => (d ? format(parseISO(d.slice(0, 10)), 'EEE d. MMM', { locale: dateFnsLocale() }) : '');

  const nextEvent = upcoming[0];
  const context = overdue.length > 0
    ? tx`${namen(overdue.map(b => b.mitgliedName))} haben noch offene Beiträge über der Frist.`
    : understaffed.length > 0
      ? tx`Für „${understaffed[0].s.fields.bezeichnung ?? ''}“ fehlen noch Helfer.`
      : nextEvent
        ? tx`Als Nächstes steht „${nextEvent.fields.titel ?? ''}“ am ${dateLabel(nextEvent.fields.datum)} an.`
        : tx`Alles im grünen Bereich im Verein.`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{gruss(clock)}</h1>
          <p className="text-sm text-muted-foreground">{context}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => goto('#/intents/veranstaltung-anlegen')}>
            <IconCalendarPlus size={16} className="shrink-0" />
            {tx('Veranstaltung anlegen')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => goto('#/intents/helferschichten-planen')}>
            <IconHeartHandshake size={16} className="shrink-0" />
            {tx('Helferschichten planen')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => goto('#/intents/jahresbeitraege-erzeugen')}>
            <IconCoin size={16} className="shrink-0" />
            {tx('Jahresbeiträge erzeugen')}
          </Button>
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        hero={overdue.length > 0 ? (
          <HeroBanner
            icon={<IconAlertTriangle size={18} />}
            action={{
              label: overdueToRemind.length > 0 ? tx('Mahnen') : tx('Beiträge ansehen'),
              onClick: () => {
                const first = overdueToRemind[0];
                const go = first ? flowActionFor('beitraege', 'status', first.record_id, 'gemahnt') : null;
                if (go) go(); else goto('#/intents/beitraege-mahnen');
              },
            }}
          >
            <b>{namen(overdue.map(b => b.mitgliedName))}</b>{' '}
            {overdue.length === 1
              ? tx`— ${formatCurrency(overdue[0].fields.betrag ?? 0)} Beitrag überfällig seit ${formatDate(overdue[0].fields.faellig_am)}.`
              : tx`— ${countOf('beitraege', overdue.length, appLabel('beitraege'))} überfällig, ältester seit ${formatDate(overdue[0].fields.faellig_am)}.`}
          </HeroBanner>
        ) : undefined}
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Offene Beiträge')}
              value={formatCurrency(openSum)}
              icon={<IconCoin size={18} className="text-muted-foreground" />}
              onClick={() => goto('#/intents/zahlung-verbuchen')}
            />
            <StatStripItem
              title={tx('Fehlende Helfer')}
              value={missingTotal}
              tone={missingTotal > 0 ? 'warning' : 'default'}
              icon={<IconUsersGroup size={18} className="text-muted-foreground" />}
              onClick={() => goto('#/intents/helferschichten-planen')}
            />
            <StatStripItem
              title={tx('Auf der Warteliste')}
              value={waitlist.length}
              icon={<IconHourglass size={18} className="text-muted-foreground" />}
              onClick={() => goto('#/intents/zu-veranstaltung-anmelden')}
            />
          </StatStrip>
        }
        primary={
          <CalendarWidget
            events={events}
            defaultView="month"
            locale={dateFnsLocale()}
            onEventClick={onEventClick}
          />
        }
        aside={
          <>
            <WorkList
              title={tx('Offene Beiträge')}
              icon={<IconCoin size={16} />}
              items={openFees.map(b => {
                const late = (b.fields.faellig_am ?? '9999').slice(0, 10) < today;
                return {
                  id: b.record_id,
                  title: b.mitgliedName,
                  secondLine: (
                    <>
                      <span className={late ? 'font-medium text-destructive' : 'font-medium text-amber-600'}>
                        {b.fields.status?.label}
                      </span>
                      <span className="text-muted-foreground"> · {formatCurrency(b.fields.betrag ?? 0)} · {tx('fällig')} {formatDate(b.fields.faellig_am)}</span>
                    </>
                  ),
                  action: feeAction(b),
                };
              })}
              onItemClick={id => { const r = openFees.find(x => x.record_id === id); if (r) crud.beitraege.openDetail(r); }}
              empty={{ text: tx('Alle Beiträge sind beglichen.'), action: { label: tx('Jahresbeiträge erzeugen'), onClick: () => goto('#/intents/jahresbeitraege-erzeugen') } }}
            />
            <WorkList
              title={tx('Schichten mit fehlenden Helfern')}
              icon={<IconUsersGroup size={16} />}
              items={understaffed.map(x => ({
                id: x.s.record_id,
                title: x.s.fields.bezeichnung ?? tx('Helferschicht'),
                secondLine: (
                  <>
                    <span className="font-medium text-destructive">{tx`${x.missing} fehlen`}</span>
                    <span className="text-muted-foreground"> · {x.s.veranstaltungName} · {dateLabel(x.s.fields.beginn)}</span>
                  </>
                ),
              }))}
              onItemClick={id => { const r = understaffed.find(x => x.s.record_id === id); if (r) crud.helferschichten.openDetail(r.s); }}
              empty={{ text: tx('Alle Schichten sind besetzt.'), action: { label: tx('Schichten planen'), onClick: () => goto('#/intents/helferschichten-planen') } }}
            />
            <WorkList
              title={tx('Warteliste')}
              icon={<IconCalendarEvent size={16} />}
              items={waitlist.map(a => ({
                id: a.record_id,
                title: a.mitgliedName,
                secondLine: (
                  <>
                    <span className="font-medium text-amber-600">{tx('Warteliste')}</span>
                    <span className="text-muted-foreground"> · {a.veranstaltungName}</span>
                  </>
                ),
              }))}
              onItemClick={id => { const r = waitlist.find(x => x.record_id === id); if (r) crud.anmeldungen.openDetail(r); }}
              empty={{
                text: nextEvent ? tx`Niemand wartet — nächste Veranstaltung: ${nextEvent.fields.titel ?? ''}` : tx('Niemand wartet.'),
                action: { label: tx('Zu Veranstaltung anmelden'), onClick: () => goto('#/intents/zu-veranstaltung-anmelden') },
              }}
            />
          </>
        }
      />
      {crud.surfaces}
    </div>
  );
}
