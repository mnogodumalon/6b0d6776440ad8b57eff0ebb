// Auto-generated. Per-entity form-enhancements config for "Veranstaltungen".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: ["titel", {"row": ["datum", "uhrzeit"], "cols": "1fr 1fr"}, "status", "abteilung", "ort", {"row": ["max_teilnehmer", "kostenbeitrag"], "cols": "1fr 1fr"}, "anmeldeschluss", "beschreibung"],
  defaults: {
    'datum': { kind: 'today' },
    'status': { kind: 'lookup', key: 'geplant', label: 'Geplant' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
