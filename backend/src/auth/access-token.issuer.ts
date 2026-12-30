/** Stellt signierte Access-Token aus. */
export interface AccessTokenIssuer {
  signAccessToken(userId: string, version?: number, mfa?: boolean): Promise<string>;
}
