import { randomUUID } from 'node:crypto';

import type { NextFunction, Request, Response } from 'express';

import type { JsonLog } from '../common/json-log';
import type { Membership } from '../tenancy/membership';

/** Gültiges Format einer vom Proxy übernommenen Request-ID (verhindert Log-Injection über den Header). */
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export type RequestWithContext = Request & { requestId?: string; userId?: string; membership?: Membership };

/**
 * Routen-Template der bedienten Route (z. B. `/api/v1/files/download/:token`) statt des rohen Pfads:
 * Pfad-Parameter können Zugangsdaten tragen (E20). Ohne zugeordnete Route `undefined`.
 */
function routenTemplate(request: Request): string | undefined {
  const route: unknown = request.route;
  if (typeof route === 'object' && route !== null && 'path' in route && typeof route.path === 'string') {
    return request.baseUrl + route.path;
  }
  return undefined;
}

/**
 * Vergibt je Anfrage eine Request-ID (übernimmt `X-Request-Id` des Proxys, wenn sie gültig ist),
 * liefert sie im Antwort-Header zurück und schreibt nach der Antwort **eine JSON-Zeile** (`event: http.request`)
 * über den zentralen Logger: ID, Methode, Routen-Template (fehlt ohne zugeordnete Route), Status, Dauer,
 * Konto-ID (nur aus dem verifizierten Token) und Organisation (`tenantId`, nur nach vom OrgGuard geprüfter Mitgliedschaft;
 * eine nur angefragte, fremde Organisation erscheint hier nicht).
 *
 * Bewusst nicht geloggt: roher Pfad, Query-String, Header (Authorization, Cookie), Body, IP-Adressen, E-Mails.
 * Die IP steht im nginx-Log und in Security-Events; korreliert wird über die Request-ID.
 * Einlöse-Links, Kalender-Token und Passwörter dürfen nie in Logs landen (Gesamtauftrag §5, §10).
 */
export function requestLogger(log: JsonLog) {
  return (request: RequestWithContext, response: Response, next: NextFunction): void => {
    const eingehend = request.headers['x-request-id'];
    const requestId =
      typeof eingehend === 'string' && REQUEST_ID.test(eingehend) ? eingehend : randomUUID();
    request.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);

    const start = performance.now();
    response.on('finish', () => {
      log.schreibe('info', {
        event: 'http.request',
        requestId,
        method: request.method,
        route: routenTemplate(request),
        statusCode: response.statusCode,
        durationMs: Math.round(performance.now() - start),
        userId: request.userId,
        tenantId: request.membership?.member.organization_id,
      });
    });
    next();
  };
}
