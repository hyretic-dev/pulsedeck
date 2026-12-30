import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { AuthError } from '../auth/auth.error';
import { SicherheitsAblehnung } from '../common/http-error';
import type { SecurityLog } from '../common/security-log';
import { type KontextRequest, requestKontext } from './request-kontext';

/** Einheitlicher Fehlervertrag: HTTP-Status korrekt, Body immer { code, message }. */
const CODES_NACH_STATUS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'validation_failed',
  [HttpStatus.UNAUTHORIZED]: 'unauthorized',
  [HttpStatus.FORBIDDEN]: 'forbidden',
  [HttpStatus.NOT_FOUND]: 'not_found',
  [HttpStatus.CONFLICT]: 'conflict',
  [HttpStatus.TOO_MANY_REQUESTS]: 'rate_limited',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'internal_error',
};

/**
 * Zentrale Stelle für Sicherheitsereignisse aus Fehlern (Logging-Regel §3): Ablehnungen mit internem Grund
 * (`SicherheitsAblehnung` aus den Guards), Rate-Limits (429) und unbehandelte Fehler. Den fachlichen Ausgang der
 * Auth-Flows (`AuthError`) meldet der SicherheitsereignisInterceptor. Fehlende Tokens und unbekannte Pfade erzeugen
 * kein Ereignis (anonymes Rauschen, Logging-Regel §5).
 */
@Catch()
export class ErrorContractFilter implements ExceptionFilter {
  private readonly logger = new Logger('Fehler');

  constructor(private readonly sicherheit: SecurityLog) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<KontextRequest>();

    if (exception instanceof AuthError) {
      response
        .status(exception.status)
        .json({ code: exception.code, message: exception.message });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      this.meldeAblehnung(exception, status, request);
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null && 'code' in body && 'message' in body) {
        response.status(status).json({ code: body.code, message: body.message });
        return;
      }
      const message =
        typeof body === 'string'
          ? body
          : Array.isArray((body as { message?: unknown }).message)
            ? ((body as { message: unknown[] }).message[0] as string)
            : ((body as { message?: unknown }).message as string | undefined) ??
              exception.message;
      response
        .status(status)
        .json({ code: CODES_NACH_STATUS[status] ?? 'error', message });
      return;
    }

    // Unbekannte Fehler: Details nur ins Server-Log (keine Secrets nach außen), mit Request-ID zur Korrelation.
    this.sicherheit.schreibe({
      ...requestKontext(request),
      event: 'system.unhandled_error',
      outcome: 'failure',
      statusCode: 500,
      errorClass: exception instanceof Error ? exception.constructor.name : typeof exception,
    });
    const requestId = request.requestId;
    this.logger.error(
      `Unbehandelter Fehler${requestId ? ` (requestId=${requestId})` : ''}`,
      exception instanceof Error ? exception.stack : undefined
    );
    response.status(500).json({ code: 'internal_error', message: 'Interner Serverfehler' });
  }

  private meldeAblehnung(exception: HttpException, status: number, request: KontextRequest): void {
    if (exception instanceof SicherheitsAblehnung) {
      const kontext = requestKontext(request);
      const { event, reason, userId, tenantId } = exception.ereignis;
      this.sicherheit.schreibe({
        ...kontext,
        userId: userId ?? kontext.userId,
        tenantId: tenantId ?? kontext.tenantId,
        event,
        outcome: 'denied',
        reason,
        statusCode: status,
      });
    } else if (status === HttpStatus.TOO_MANY_REQUESTS) {
      this.sicherheit.schreibe({ ...requestKontext(request), event: 'security.rate_limited', outcome: 'denied', statusCode: status });
    }
  }
}
