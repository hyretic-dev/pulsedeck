import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { Inject } from '@nestjs/common';

import { type AblehnungsEreignis, SicherheitsAblehnung } from '../common/http-error';

import { AUTH_USER_REPOSITORY } from './auth.tokens';
import { type JwtPayload, TokenService, tokenVeraltet } from './token.service';
import type { AuthUserRepository } from './auth-user.repository';

/** Gleiche Antwort für jedes unbrauchbare Token (keine Unterscheidung nach außen); der Grund geht nur ins Security-Log. */
function sitzungUngueltig(ereignis: AblehnungsEreignis): SicherheitsAblehnung {
  return new SicherheitsAblehnung(401, { code: 'unauthorized', message: 'Sitzung ungültig oder abgelaufen' }, ereignis);
}

/** Nutzer am Request; Identität kommt ausschließlich aus dem verifizierten Bearer-JWT. */
export interface AuthentifizierterRequest {
  userId: string;
}

/**
 * Prüft Bearer-JWT (HS256, iss, aud, exp), lädt den Nutzer und lehnt
 * gesperrte Konten ab. Nutzer-ID wird serverseitig gesetzt.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    @Inject(AUTH_USER_REPOSITORY)
    private readonly users: AuthUserRepository
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ headers: { authorization?: string }; userId?: string; mfa?: boolean }>();

    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new HttpException(
        { code: 'unauthorized', message: 'Nicht authentifiziert' },
        401
      );
    }

    let token: JwtPayload;
    try {
      token = await this.tokens.verifyAccessToken(authorization.slice(7));
    } catch {
      throw sitzungUngueltig({ event: 'auth.token_invalid', reason: 'invalid_token' });
    }

    const userId = token.sub;
    const user = await this.users.findById(userId);
    if (!user) throw sitzungUngueltig({ event: 'auth.token_invalid', reason: 'unknown_account', userId });
    if (user.isBlocked) throw sitzungUngueltig({ event: 'auth.token_invalid', reason: 'account_blocked', userId });
    if (tokenVeraltet(token, user)) throw sitzungUngueltig({ event: 'auth.token_invalid', reason: 'session_invalid', userId });

    request.userId = userId;
    request.mfa = token.mfa;
    return true;
  }
}
