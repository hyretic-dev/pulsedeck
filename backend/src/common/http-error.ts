import { HttpException } from '@nestjs/common';

import type { SecurityEventKey, SecurityReason } from './security-log';

/** Fachlicher Fehler im einheitlichen Vertrag `{ code, message }` (E18). */
export function apiFehler(status: number, code: string, message: string): HttpException {
  return new HttpException({ code, message }, status);
}

export const nichtGefunden = (was: string) => apiFehler(404, 'not_found', `${was} nicht gefunden`);
export const verboten = (message = 'Keine Berechtigung') => apiFehler(403, 'forbidden', message);
export const ungueltig = (message: string) => apiFehler(400, 'validation_failed', message);
export const konflikt = (code: string, message: string) => apiFehler(409, code, message);

/** Was eine Ablehnung ins Security-Log schreibt; Konto und Organisation nur, wenn sie noch nicht am Request stehen. */
export interface AblehnungsEreignis {
  event: SecurityEventKey;
  reason: SecurityReason;
  userId?: string;
  tenantId?: string;
}

/**
 * Abgelehnter Zugriff mit internem Grund (Logging-Regel §5): Die Antwort bleibt `{ code, message }` wie bei jeder
 * HttpException, Ereignis und genauer Grund gehen nur ins Security-Log (ErrorContractFilter), nie an den Client.
 */
export class SicherheitsAblehnung extends HttpException {
  constructor(
    status: 401 | 403,
    body: { code: string; message: string },
    readonly ereignis: AblehnungsEreignis
  ) {
    super(body, status);
  }
}
