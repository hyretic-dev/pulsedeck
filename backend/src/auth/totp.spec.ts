import { describe, expect, it } from 'vitest';

import { base32, otpauthUri, passenderSchritt, totp } from './totp';

/** Testvektoren aus RFC 6238, Anhang B (SHA-1), auf sechs Stellen gekürzt. */
const GEHEIMNIS = base32(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])('entspricht RFC 6238 bei t=%i', (t, code) => {
    expect(totp(GEHEIMNIS, Math.floor(t / 30))).toBe(code);
  });
  it('nimmt einen Schritt Uhrabweichung an, mehr nicht, und jeden Code nur einmal', () => {
    const jetzt = 1_800_000_000_000;
    const s = jetzt / 30_000;
    for (const d of [-1, 0, 1]) expect(passenderSchritt(GEHEIMNIS, totp(GEHEIMNIS, s + d), 0, jetzt)).toBe(s + d);
    for (const d of [-2, 2]) expect(passenderSchritt(GEHEIMNIS, totp(GEHEIMNIS, s + d), 0, jetzt)).toBeNull();
    expect(passenderSchritt(GEHEIMNIS, totp(GEHEIMNIS, s), s, jetzt)).toBeNull();
    for (const code of ['', '12345', '1234567', 'abcdef', '１２３４５６']) expect(passenderSchritt(GEHEIMNIS, code, 0, jetzt)).toBeNull();
  });
  it('beschreibt das Konto für die App', () => {
    expect(otpauthUri('ABC', 'a@example.org')).toBe('otpauth://totp/PulseDeck%20Admin%3Aa%40example.org?secret=ABC&issuer=PulseDeck%20Admin');
  });
});
