import { createHmac, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SCHRITT_SEKUNDEN = 30;

export function base32(bytes: Uint8Array): string {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((g) => ALPHABET[parseInt(g.padEnd(5, '0'), 2)]).join('');
}

function ausBase32(text: string): Buffer {
  const bits = [...text].map((z) => ALPHABET.indexOf(z).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const zeitschritt = (jetzt = Date.now()): number => Math.floor(jetzt / 1000 / SCHRITT_SEKUNDEN);

/** Sechsstelliger Code eines Zeitschritts (RFC 6238 mit SHA-1, wie ihn alle Authenticator-Apps erwarten). */
export function totp(geheimnis: string, schritt: number): string {
  const zaehler = Buffer.alloc(8);
  zaehler.writeBigUInt64BE(BigInt(schritt));
  const hmac = createHmac('sha1', ausBase32(geheimnis)).update(zaehler).digest();
  const versatz = hmac[hmac.length - 1] & 0x0f;
  return String((hmac.readUInt32BE(versatz) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Zeitschritt, zu dem der Code passt: der aktuelle oder ein Nachbar (Uhrabweichung), aber nur nach `letzter`. Sonst null. */
export function passenderSchritt(geheimnis: string, code: string, letzter: number, jetzt = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const mitte = zeitschritt(jetzt);
  let treffer: number | null = null;
  for (const schritt of [mitte - 1, mitte, mitte + 1]) {
    if (timingSafeEqual(Buffer.from(totp(geheimnis, schritt)), Buffer.from(code)) && schritt > letzter) treffer ??= schritt;
  }
  return treffer;
}

/** Ohne `algorithm`, `digits`, `period`: Es sind die Standardwerte, und der QR-Code bleibt gut lesbar. */
export function otpauthUri(geheimnis: string, konto: string): string {
  return `otpauth://totp/${encodeURIComponent(`PulseDeck Admin:${konto}`)}?secret=${geheimnis}&issuer=${encodeURIComponent('PulseDeck Admin')}`;
}
