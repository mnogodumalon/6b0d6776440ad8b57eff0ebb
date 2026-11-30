/**
 * DesignedEntry — a page where a visitor makes ONE entry, drawn from its DESIGN
 * (public-page-design, shape `entry`).
 *
 * The page's workings come from its generated hook (`use<Page>Page()` on `usePublicEntry`):
 * which record it is about, what the entry carries, the fresh check before the send. This
 * renderer only draws the states: the head (the linked record), the record the visitor answers
 * about (or a choice when there are several), the form, the entries so far, the closing state
 * with the device code and „another“, the empty and the unavailable frames.
 *
 *   export default function Feedback() {
 *     return <DesignedEntry page={useFeedbackPage()} design={ENTRY_DESIGNS['feedback']} />;
 *   }
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { IconCircleCheck, IconLoader2, IconMessageCircle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { tx } from '@/i18n';
import { formatDateTime } from '@/lib/formatters';
import { fieldText, type JourneyRecord, type PublicEntryView } from '@/lib/journey';
import { labelOf, type EntityKey } from '@/lib/journey/rules';
import type { EntryDesign } from '@/config/designs';
import { Bound } from '@/components/blocks/Bound';
import { FieldErrorSummary } from '@/components/blocks/FieldErrorSummary';
import { PublicShell } from '@/components/PublicShell';

/** What an entry page hook returns — every generated `use<Page>Page()` of shape `entry` fits. */
export interface EntryPageModel {
  state: 'loading' | 'unavailable' | 'missing-link' | 'empty' | 'open' | 'sent';
  heading: string;
  lead: string;
  facts: Array<{ key: string; label: string; text: string }>;
  entry: PublicEntryView;
  retry(): void;
  base: { linkedId: string | null };
}

export function DesignedEntry({ page, design }: { page: EntryPageModel; design: EntryDesign }) {
  const e = page.entry;
  const spec = e.spec;
  const thanksRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (page.state === 'sent') thanksRef.current?.focus?.();
  }, [page.state]);

  if (page.state === 'loading') return <PublicShell loading />;
  if (page.state === 'unavailable') {
    return (
      <PublicShell plain>
        <Frame>
          <div className="flex flex-col items-start gap-3 p-6 sm:p-8" role="alert">
            <p className="text-sm">{tx('Die Seite konnte gerade nicht geladen werden.')}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={page.retry}>{tx('Erneut versuchen')}</Button>
          </div>
        </Frame>
      </PublicShell>
    );
  }
  if (page.state === 'missing-link') {
    return (
      <PublicShell plain>
        <Frame>
          <p className="p-6 text-sm sm:p-8" role="alert" data-public-link-invalid="">
            {page.base.linkedId
              ? tx('Dieser Link ist nicht mehr gültig. Bitte den aktuellen Link oder QR-Code verwenden.')
              : tx('Dieser Link ist unvollständig. Bitte öffne den Link, den du bekommen hast.')}
          </p>
        </Frame>
      </PublicShell>
    );
  }

  const shownFacts = design.facts.map(k => page.facts.find(f => f.key === k)).filter((f): f is EntryPageModel['facts'][number] => Boolean(f));
  const head = (
    <header className={design.head === 'invitation' ? 'bg-accent px-6 py-7 sm:px-8 sm:py-9' : 'border-b border-border px-6 pb-5 pt-6 sm:px-8 sm:pt-8'} data-design-head={design.head}>
      {design.eyebrow ? <p className="text-sm font-semibold text-accent-foreground">{design.eyebrow}</p> : null}
      <h1 className={`${design.head === 'invitation' ? 'mt-1 text-3xl' : 'text-2xl'} font-semibold leading-tight tracking-tight`}>{page.heading}</h1>
      {design.lead || page.lead ? <p className="mt-2 text-base text-[var(--text-subtle)]">{design.lead || page.lead}</p> : null}
      {shownFacts.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2" data-design-facts="">
          {shownFacts.map(f => (
            <li key={f.key} className={`rounded-full px-3 py-1 text-sm ${design.head === 'invitation' ? 'bg-card' : 'bg-muted/60'}`}>
              <span className="sr-only">{f.label}: </span>{f.text}
            </li>
          ))}
        </ul>
      ) : null}
    </header>
  );

  const S = spec.subject;
  // every visitor field, in the design's order: the named ones first, the rest as planned — never fewer
  const fieldOrder = [...design.fields.filter(k => e.fields.includes(k)), ...e.fields.filter(k => !design.fields.includes(k))];
  const titleOf = (r: JourneyRecord): string => (S && S.title ? fieldText(r, S.title) : '') || '—';
  const bodyOf = (r: JourneyRecord): ReactNode => (S && S.body.length ? (
    <div className="mt-1 flex flex-col gap-1">
      {S.body.map(k => { const t = fieldText(r, k); return t ? <p key={k} className="whitespace-pre-line text-sm text-[var(--text-subtle)]">{t}</p> : null; })}
    </div>
  ) : null);

  /** the record the visitor answers about — one card, or a choice when there are several */
  const subject = (): ReactNode => {
    if (!S) return null;
    if (e.needsPick) {
      const groupId = `${spec.entity}-${spec.shownRef ?? 'subject'}`;
      const open = e.tried && !e.subject;
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium" id={`${groupId}-label`}>{tx('Wähle aus, worauf sich dein Eintrag bezieht')}</p>
          <div
            role="radiogroup"
            id={groupId}
            aria-labelledby={`${groupId}-label`}
            aria-required="true"
            aria-invalid={open || undefined}
            className={`flex flex-col gap-2 ${open ? 'rounded-2xl ring-2 ring-destructive/40 ring-offset-2 ring-offset-background' : ''}`}
            data-entry-subjects=""
          >
            {e.subjects.map(r => {
              const on = e.picked === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => e.pick(r.id)}
                  className={`min-h-11 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    on ? 'border-primary bg-accent' : 'border-border bg-card hover:border-foreground/40'
                  }`}
                >
                  <span className="block font-semibold leading-snug">{titleOf(r)}</span>
                  {bodyOf(r)}
                </button>
              );
            })}
          </div>
          {open ? <p role="alert" className="text-sm text-destructive">{tx('Bitte wähle zuerst aus, worauf sich dein Eintrag bezieht.')}</p> : null}
        </div>
      );
    }
    const r = e.subject;
    if (!r) return null;
    if (design.subject === 'statement') {
      // the record IS the page's question: its title large, its body under it, no frame
      return (
        <div className="flex flex-col gap-1" data-entry-subject={r.id} data-design-subject="statement">
          <p className="text-2xl font-semibold leading-tight tracking-tight">{titleOf(r)}</p>
          {bodyOf(r)}
        </div>
      );
    }
    return (
      <div className="rounded-2xl bg-muted/50 p-4 sm:p-5" data-entry-subject={r.id} data-design-subject="card">
        <div className="flex items-start gap-3">
          <IconMessageCircle size={22} stroke={1.5} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-snug">{titleOf(r)}</p>
            {bodyOf(r)}
          </div>
        </div>
      </div>
    );
  };

  /** the entries so far, newest first — as a list, as their number, or not at all */
  const entriesView = (): ReactNode => {
    if (!spec.entries || spec.entries.columns.length === 0 || design.entries === 'hidden') return null;
    if (design.entries === 'count') {
      return (
        <p className="text-sm text-muted-foreground" data-entry-entries="" data-design-entries="count">
          {e.entries.length === 1 ? tx('Bisher 1 Eintrag') : tx('Bisher {n} Einträge').replace('{n}', String(e.entries.length))}
        </p>
      );
    }
    const cols = spec.entries.columns;
    return (
      <section className="flex flex-col gap-2" data-entry-entries="" data-design-entries="list">
        <h2 className="text-base font-semibold">{tx('Bisherige Einträge')} ({e.entries.length})</h2>
        {e.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx('Noch gibt es keine Einträge.')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
            {e.entries.slice(0, 50).map(r => (
              <li key={r.id} className="flex flex-col gap-0.5 p-3 sm:p-4">
                {cols.map((k, i) => {
                  const t = fieldText(r, k);
                  if (!t) return null;
                  return i === cols.length - 1 || cols.length === 1
                    ? <p key={k} className="whitespace-pre-line text-sm">{t}</p>
                    : <p key={k} className="text-xs text-muted-foreground"><span className="sr-only">{labelOf(spec.entity as EntityKey, k)}: </span>{t}</p>;
                })}
                {r.createdAt ? <p className="text-xs text-muted-foreground">{formatDateTime(r.createdAt) || ''}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  let body: ReactNode;
  if (page.state === 'empty') {
    body = (
      <div className="flex flex-col items-start gap-3" data-entry-state="empty">
        <p className="text-sm text-muted-foreground">{tx('Gerade gibt es hier nichts zu beantworten. Schau gleich noch einmal vorbei.')}</p>
        <Button type="button" variant="outline" className="min-h-11" onClick={page.retry}>{tx('Neu laden')}</Button>
      </div>
    );
  } else if (page.state === 'sent') {
    body = (
      <div className="flex flex-col gap-4" data-entry-state="done">
        <div ref={thanksRef} tabIndex={-1} className="rounded-2xl border border-border bg-card p-4 outline-none sm:p-5" data-journey-success="" role="status">
          <div className="flex items-start gap-3">
            <IconCircleCheck size={24} stroke={1.5} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight">{design.thanks || tx('Danke — dein Eintrag ist gespeichert.')}</h2>
          </div>
          {e.subject ? <p className="mt-2 text-sm text-muted-foreground">{titleOf(e.subject)}</p> : null}
          {e.sent.length > 0 ? (
            <dl className="mt-3 flex flex-col gap-1 text-sm" data-entry-sent="">
              {e.sent.map(row => (
                <div key={row.key} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                  <dt className="text-muted-foreground sm:w-40 sm:shrink-0">{row.label}</dt>
                  <dd className="whitespace-pre-line font-medium">{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {design.code === 'show' && e.code ? (
            <p className="mt-3 text-sm" data-entry-code="">
              {tx('Dein Kürzel')}: <span className="rounded-md bg-muted px-2 py-0.5 font-mono font-semibold tracking-widest">{e.code}</span>
            </p>
          ) : null}
          <div className="mt-4">
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={e.another} data-journey-again="">
              {design.another || tx('Weiteren Eintrag machen')}
            </Button>
          </div>
        </div>
        {entriesView()}
      </div>
    );
  } else {
    const sendButton = (
      <Button type="submit" disabled={e.submit.submitting} className="min-h-11 w-full sm:w-auto" data-journey-confirm="">
        {e.submit.submitting ? <IconLoader2 size={16} stroke={1.5} className="mr-2 animate-spin" aria-hidden="true" /> : null}
        {e.submit.submitting ? tx('Wird gesendet …') : (design.send || tx('Senden'))}
      </Button>
    );
    body = (
      <div className="flex flex-col gap-6">
        <form onSubmit={ev => { void e.send(ev); }} noValidate className="flex flex-col gap-4" data-entry-state="form">
          {subject()}
          {design.question ? <p className="text-base font-medium">{design.question}</p> : null}
          {e.tried ? <FieldErrorSummary forms={[e.form]} /> : null}
          {fieldOrder.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2" data-entry-fields="">
              {fieldOrder.map(k => {
                const kind = e.form.rules[k]?.kind;
                const wide = kind === 'textarea' || kind === 'lookup' || kind === 'bool' || kind === 'geo' || kind === 'file';
                return (
                  <Bound
                    key={k}
                    form={e.form}
                    name={k}
                    label={design.labels[k] || undefined}
                    placeholder={design.placeholders[k] || undefined}
                    className={wide ? 'sm:col-span-2' : undefined}
                    rows={4}
                  />
                );
              })}
            </div>
          ) : null}
          {e.submit.offline ? (
            <p role="status" className="rounded-xl bg-muted px-3 py-2 text-sm" data-entry-offline="">
              {tx('Keine Verbindung — deine Eingaben sind gesichert. Sobald das Netz wieder da ist, senden wir sie automatisch.')}
            </p>
          ) : e.submit.limited ? (
            <p role="status" className="rounded-xl bg-muted px-3 py-2 text-sm">{tx('Gerade sind viele gleichzeitig hier — wir senden gleich noch einmal.')}</p>
          ) : e.submit.error ? (
            <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{e.submit.error.message}</p>
          ) : null}
          <div>{sendButton}</div>
        </form>
        {entriesView()}
      </div>
    );
  }

  return (
    <PublicShell plain>
      <Frame>
        {head}
        <div className="p-6 sm:p-8">{body}</div>
      </Frame>
    </PublicShell>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[27px] bg-card shadow-lg" data-design-frame="">
      <div className="h-2 bg-primary" aria-hidden="true" />
      {children}
    </div>
  );
}

export default DesignedEntry;
