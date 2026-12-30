import type { Request } from 'express';

import type { SecurityEvent } from '../common/security-log';
import type { Membership } from '../tenancy/membership';

/** Request mit den serverseitig gesetzten Werten: Request-ID (requestLogger), Konto (JwtAuthGuard), Mitgliedschaft (OrgGuard). */
export type KontextRequest = Request & { requestId?: string; userId?: string; membership?: Membership };

/**
 * Routen-Template der bedienten Route (z. B. `/api/v1/files/download/:token`) statt des rohen Pfads:
 * Pfad-Parameter können Zugangsdaten tragen (E20). Ohne zugeordnete Route `undefined`.
 */
export function routenTemplate(request: Request): string | undefined {
  const route: unknown = request.route;
  if (typeof route === 'object' && route !== null && 'path' in route && typeof route.path === 'string') {
    return request.baseUrl + route.path;
  }
  return undefined;
}

export type RequestKontext = Pick<SecurityEvent, 'requestId' | 'ip' | 'userId' | 'tenantId' | 'method' | 'route' | 'userAgent'>;

/**
 * Kontextfelder eines Sicherheitsereignisses, nur aus serverseitig geprüften Quellen: IP über `trust proxy`, Konto aus
 * dem verifizierten Token, Organisation erst nach geprüfter Mitgliedschaft. Keine Header außer dem User-Agent.
 */
export function requestKontext(request: KontextRequest): RequestKontext {
  const userAgent = request.headers['user-agent'];
  return {
    requestId: request.requestId,
    ip: request.ip,
    userId: request.userId,
    tenantId: request.membership?.member.organization_id,
    method: request.method,
    route: routenTemplate(request),
    userAgent: typeof userAgent === 'string' ? userAgent : undefined,
  };
}
