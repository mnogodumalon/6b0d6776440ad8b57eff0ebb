// Auto-generated. Per-entity form-enhancements config for "Anmeldungen".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [{"row": ["veranstaltung", "mitglied"], "cols": "1fr 1fr"}, {"row": ["angemeldet_am", "anzahl_personen"], "cols": "1fr 1fr"}, "status", "bemerkung"],
  defaults: {
    'angemeldet_am': { kind: 'today' },
    'anzahl_personen': { kind: 'literal', value: 1 },
    'status': { kind: 'lookup', key: 'angemeldet', label: 'Angemeldet' },
  },
  computed: {
    '_anmeldung_gesamtkosten': { op: 'mul', left: { kind: 'field', key: 'anzahl_personen' }, right: { kind: 'applookup', ownKey: 'veranstaltung', lookupKey: 'kostenbeitrag' } },
  },
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
