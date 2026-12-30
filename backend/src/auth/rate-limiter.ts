import { apiFehler } from '../common/http-error';

/**
 * Port für Missbrauchsschutz (Auftrag §5): Festfenster-Rate-Limit.
 * Der Schlüssel kombiniert Fachkontext, E-Mail und IP, z. B.
 * `login:mail@example.org:203.0.113.4`.
 */
export interface RateLimitResult {
  allowed: boolean;
}

export interface RateLimiter {
  consume(key: string): Promise<RateLimitResult>;
}

/** Begrenzt die Abfrage des aktuellen Passworts je Konto: Eine fremde Sitzung darf es nicht durchprobieren können. */
export async function begrenzePasswortabfrage(limiter: RateLimiter, userId: string): Promise<void> {
  if (!(await limiter.consume(`password-check:${userId}`)).allowed) throw apiFehler(429, 'rate_limited', 'Zu viele Versuche. Bitte später erneut versuchen.');
}

/** Konfigurierbare Werte pro Endpunkt-Gruppe (Login bzw. Mail-Versand). */
export interface RateLimitConfig {
  max: number;
  windowMs: number;
}
