/**
 * Port für den Benutzerzugriff des Auth-Moduls.
 * Implementierung (PostgreSQL) entsteht in der Infrastrukturschicht.
 */
export interface AuthUser {
  id: string;
  email: string;
  passwordHash: string;
  emailVerified: boolean;
  isBlocked: boolean;
  /** false = eingeladenes Konto ohne selbst gesetztes Passwort (Standard: true). */
  passwordSet?: boolean;
  /** Plattformadministrator (Standard: false). */
  isPlatformAdmin?: boolean;
  /** Steigt, sobald alle ausgestellten Zugriffstokens ungültig werden sollen (Standard: 0). */
  tokenVersion?: number;
}

export interface AuthUserRepository {
  findByEmail(email: string): Promise<AuthUser | null>;
  findById(id: string): Promise<AuthUser | null>;
  create(email: string, passwordHash: string): Promise<AuthUser>;
  /** Konto für eine Einladung: unbestätigt, mit unbenutzbarem Hash, `passwordSet = false`. */
  createInvited(email: string, unusablePasswordHash: string): Promise<AuthUser>;
  /** Bestätigt die Adresse und entwertet Zugriffstokens aus der Zeit davor. */
  markEmailVerified(id: string): Promise<void>;
  /** Neues Passwort; entwertet alle Zugriffstokens. */
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  /** Ersetzt ein Passwort unbekannter Herkunft durch einen unbenutzbaren Hash (`passwordSet = false`); entwertet alle Zugriffstokens. */
  discardPassword(id: string, unusablePasswordHash: string): Promise<void>;
  /** Neue Anmeldeadresse; `false`, wenn sie bereits zu einem anderen Konto gehört. */
  updateEmail(id: string, email: string): Promise<boolean>;
}
