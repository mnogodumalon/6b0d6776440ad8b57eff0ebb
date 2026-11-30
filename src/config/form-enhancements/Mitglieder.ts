// Auto-generated. Per-entity form-enhancements config for "Mitglieder".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: ["mitgliedsnummer", {"row": ["vorname", "nachname"], "cols": "1fr 1fr"}, "abteilung", {"row": ["status", "beitragsklasse"], "cols": "1fr 1fr"}, "geburtsdatum", {"row": ["eintrittsdatum", "austrittsdatum"], "cols": "1fr 1fr"}, {"row": ["email", "telefon"], "cols": "1fr 1fr"}, {"row": ["strasse", "hausnummer"], "cols": "2fr 1fr"}, {"row": ["plz", "ort"], "cols": "1fr 2fr"}, "sepa_mandat", "notizen"],
  defaults: {
    'eintrittsdatum': { kind: 'today' },
    'status': { kind: 'lookup', key: 'aktiv', label: 'Aktiv' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
