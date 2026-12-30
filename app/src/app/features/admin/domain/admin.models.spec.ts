import { describe, expect, it } from 'vitest';

import { KENNZAHLEN, MANDANT } from '../admin.testdaten';
import { fehltZurAktivierung, geaenderteFelder } from './admin.models';

const FORM = { name: 'Verein', slug: 'verein', description: '', primary_color: '#e3000f', logo_url: '', subscription_tier: 'free' as const, max_members: 50, branding_enabled: true };

describe('geaenderteFelder', () => {
    it('ist ohne Änderung leer; leere Texte gelten als „kein Wert“', () => {
        expect(geaenderteFelder(MANDANT, FORM)).toEqual({});
    });
    it('enthält nur geänderte Felder ohne Leerraum am Rand', () => {
        expect(geaenderteFelder(MANDANT, { ...FORM, name: ' Neuer Name ', branding_enabled: false })).toEqual({ name: 'Neuer Name', branding_enabled: false });
    });
    it('leert eine vorhandene Beschreibung mit null', () => {
        expect(geaenderteFelder({ ...MANDANT, description: 'alt' }, FORM)).toEqual({ description: null });
    });
});

describe('fehltZurAktivierung', () => {
    it('nennt nur die fehlenden Schritte', () => {
        expect(fehltZurAktivierung(KENNZAHLEN)).toEqual(['5 Mitglieder', '3 Beteiligte']);
    });
});
