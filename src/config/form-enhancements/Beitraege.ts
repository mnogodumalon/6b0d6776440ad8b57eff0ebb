// Auto-generated. Per-entity form-enhancements config for "Beiträge".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: ["mitglied", {"row": ["jahr", "betrag"], "cols": "1fr 1fr"}, {"row": ["faellig_am", "status"], "cols": "1fr 1fr"}, {"row": ["bezahlt_am", "zahlungsart"], "cols": "1fr 1fr"}],
  defaults: {
    'jahr': { kind: 'currentYear' },
    'faellig_am': { kind: 'todayOffset', days: 14 },
    'status': { kind: 'lookup', key: 'offen', label: 'Offen' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
