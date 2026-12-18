import { describe, expect, it } from 'vitest';

import { SecurityLog } from './security-log';

/**
 * Zentraler Security-Logger (.agents/rules/security-logging.md): eine JSON-Zeile je Ereignis mit den festen
 * Feldnamen der Regel, nur bekannte Felder, gekürzter User-Agent, robust gegen Schreibfehler, gedrosselt.
 */
function aufbauen(drossel = { max: 100, fensterMs: 60_000, maxQuellen: 10_000 }) {
  const zeilen: string[] = [];
  let jetzt = new Date('2026-12-18T10:00:00.000Z');
  const log = new SecurityLog({
    service: 'pulsedeck-backend',
    env: 'production',
    write: (zeile) => zeilen.push(zeile),
    now: () => jetzt,
    drossel,
  });
  const vorspulen = (ms: number): void => {
    jetzt = new Date(jetzt.getTime() + ms);
  };
  return { log, zeilen, vorspulen };
}

describe('SecurityLog', () => {
  it('schreibt ein Ereignis als genau eine JSON-Zeile mit den Pflichtfeldern der Regel', () => {
    const { log, zeilen } = aufbauen();

    log.schreibe({
      event: 'auth.login_failed',
      outcome: 'denied',
      reason: 'invalid_credentials',
      requestId: 'req-12345678',
      ip: '203.0.113.7',
      userId: 'user-1',
      tenantId: 'org-1',
      method: 'POST',
      route: '/api/v1/auth/login',
      statusCode: 401,
      userAgent: 'Mozilla/5.0',
    });

    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]).not.toContain('\n');
    expect(JSON.parse(zeilen[0])).toEqual({
      ts: '2026-12-18T10:00:00.000Z',
      level: 'warn',
      service: 'pulsedeck-backend',
      env: 'production',
      event: 'auth.login_failed',
      outcome: 'denied',
      reason: 'invalid_credentials',
      requestId: 'req-12345678',
      ip: '203.0.113.7',
      userId: 'user-1',
      tenantId: 'org-1',
      method: 'POST',
      route: '/api/v1/auth/login',
      statusCode: 401,
      userAgent: 'Mozilla/5.0',
    });
  });

  it('leitet die Stufe aus dem Ergebnis ab: success → info, denied → warn, failure → error', () => {
    const { log, zeilen } = aufbauen();

    log.schreibe({ event: 'auth.login_success', outcome: 'success', userId: 'user-1' });
    log.schreibe({ event: 'authz.denied', outcome: 'denied', userId: 'user-1' });
    log.schreibe({ event: 'system.unhandled_error', outcome: 'failure' });

    expect(zeilen.map((zeile) => JSON.parse(zeile).level)).toEqual(['info', 'warn', 'error']);
  });

  it('übernimmt nur bekannte Felder: Secrets aus durchgereichten Objekten landen nie im Log', () => {
    const { log, zeilen } = aufbauen();
    const ereignis = {
      event: 'auth.login_success' as const,
      outcome: 'success' as const,
      userId: 'user-1',
      password: 'passwort-geheimnis',
      authorization: 'Bearer token-geheimnis',
      body: { email: 'mail@example.org' },
    };

    log.schreibe(ereignis);

    expect(zeilen[0]).not.toContain('geheimnis');
    expect(zeilen[0]).not.toContain('mail@example.org');
    expect(Object.keys(JSON.parse(zeilen[0])).sort()).toEqual(
      ['env', 'event', 'level', 'outcome', 'service', 'ts', 'userId'].sort()
    );
  });

  it('kürzt den User-Agent auf 200 Zeichen', () => {
    const { log, zeilen } = aufbauen();

    log.schreibe({ event: 'auth.login_failed', outcome: 'denied', userAgent: 'a'.repeat(500) });

    expect(JSON.parse(zeilen[0]).userAgent).toHaveLength(200);
  });

  it('bricht bei einem Schreibfehler nicht ab (Auth- und Fehlerpfade laufen weiter)', () => {
    const log = new SecurityLog({
      service: 'pulsedeck-backend',
      env: 'production',
      write: () => {
        throw new Error('stdout geschlossen');
      },
      now: () => new Date(),
      drossel: { max: 100, fensterMs: 60_000, maxQuellen: 10_000 },
    });

    expect(() => log.schreibe({ event: 'auth.token_invalid', outcome: 'denied' })).not.toThrow();
  });

  it('drosselt gleichartige Ereignisse je Quelle und meldet danach die Zahl der unterdrückten', () => {
    const { log, zeilen, vorspulen } = aufbauen({ max: 2, fensterMs: 1_000, maxQuellen: 10_000 });

    for (let i = 0; i < 5; i++) {
      log.schreibe({ event: 'security.rate_limited', outcome: 'denied', ip: '203.0.113.7' });
    }
    log.schreibe({ event: 'security.rate_limited', outcome: 'denied', ip: '198.51.100.9' });
    expect(zeilen).toHaveLength(3);

    vorspulen(1_000);
    log.schreibe({ event: 'security.rate_limited', outcome: 'denied', ip: '203.0.113.7' });

    expect(zeilen).toHaveLength(4);
    expect(JSON.parse(zeilen[3])).toMatchObject({ ip: '203.0.113.7', suppressed: 3 });
  });

  it('begrenzt die verfolgten Quellen: eine Flut aus vielen IPs füllt weder Speicher noch Log; abgelaufene Quellen werden frei', () => {
    const { log, zeilen, vorspulen } = aufbauen({ max: 1, fensterMs: 60_000, maxQuellen: 100 });

    for (let i = 0; i < 5_000; i++) {
      log.schreibe({ event: 'security.rate_limited', outcome: 'denied', ip: `10.0.${i >> 8}.${i & 255}` });
    }
    expect(zeilen.length).toBeGreaterThanOrEqual(100);
    expect(zeilen.length).toBeLessThanOrEqual(101);

    const bisher = zeilen.length;
    vorspulen(60_000);
    log.schreibe({ event: 'security.rate_limited', outcome: 'denied', ip: '203.0.113.98' });
    log.schreibe({ event: 'security.rate_limited', outcome: 'denied', ip: '203.0.113.99' });
    expect(zeilen.slice(bisher).map((zeile) => JSON.parse(zeile).ip)).toEqual(['203.0.113.98', '203.0.113.99']);
  });
});
