import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { catchError, Observable, tap, throwError } from 'rxjs';

import { AuthError } from '../auth/auth.error';
import { alsSecurityReason, SecurityLog, type SecurityEventKey } from '../common/security-log';
import { type KontextRequest, requestKontext } from './request-kontext';

const METADATEN = 'sicherheit:ereignis';

/** Welche Ereignisse ein Handler bei Erfolg bzw. fachlichem Fehlschlag (`AuthError`) auslöst. */
export interface SicherheitsereignisVorgabe {
  erfolg?: SecurityEventKey;
  fehlschlag?: SecurityEventKey;
}

/**
 * Markiert einen Handler für den SicherheitsereignisInterceptor. Ablehnungen durch Guards, Rate-Limits und unbehandelte
 * Fehler meldet der ErrorContractFilter; dieser Dekorator ist nur für den fachlichen Ausgang eines Handlers da.
 */
export const Sicherheitsereignis = (vorgabe: SicherheitsereignisVorgabe) => SetMetadata(METADATEN, vorgabe);

/** Konto einer ausgestellten Sitzung (Login, Link-Einlösung), sonst `undefined`. */
function sitzungsKonto(ergebnis: unknown): string | undefined {
  if (typeof ergebnis === 'object' && ergebnis !== null && 'userId' in ergebnis && typeof ergebnis.userId === 'string') {
    return ergebnis.userId;
  }
  return undefined;
}

/**
 * Schreibt für markierte Handler genau ein Sicherheitsereignis: bei Erfolg mit dem Konto aus der ausgestellten Sitzung
 * oder dem verifizierten Token, bei einem `AuthError` mit dessen Code als `reason`. Andere Fehler (z. B. 429) laufen
 * unverändert weiter zum ErrorContractFilter.
 */
@Injectable()
export class SicherheitsereignisInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly sicherheit: SecurityLog
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const vorgabe = this.reflector.get<SicherheitsereignisVorgabe | undefined>(METADATEN, context.getHandler());
    if (!vorgabe) return next.handle();
    const request = context.switchToHttp().getRequest<KontextRequest>();
    const response = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      tap((ergebnis: unknown) => {
        if (!vorgabe.erfolg) return;
        const kontext = requestKontext(request);
        const orgId = request.params.orgId;
        this.sicherheit.schreibe({
          ...kontext,
          userId: sitzungsKonto(ergebnis) ?? request.userId,
          // Plattformadministration hat keine Mitgliedschaft; nach Erfolg des Handlers ist die Organisation des Pfads geprüft.
          tenantId: kontext.tenantId ?? (typeof orgId === 'string' ? orgId : undefined),
          event: vorgabe.erfolg,
          outcome: 'success',
          statusCode: response.statusCode,
        });
      }),
      catchError((fehler: unknown) => {
        if (vorgabe.fehlschlag && fehler instanceof AuthError) {
          this.sicherheit.schreibe({
            ...requestKontext(request),
            event: vorgabe.fehlschlag,
            outcome: 'denied',
            reason: alsSecurityReason(fehler.code),
            statusCode: fehler.status,
          });
        }
        return throwError(() => fehler);
      })
    );
  }
}
