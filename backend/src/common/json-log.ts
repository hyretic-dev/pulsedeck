/** Umgebung im Log (Logging-Regel §2, `.agents/rules/security-logging.md`). */
export type LogEnv = 'production' | 'staging' | 'development';
export type LogLevel = 'info' | 'warn' | 'error';
export type LogOutcome = 'success' | 'denied' | 'failure';

/** Längste User-Agent-Angabe im Log (Logging-Regel §2). */
const USER_AGENT_MAX = 200;

/** Eindeutiger App-Name im Feld `service`. */
export const SERVICE_NAME = 'pulsedeck-backend';

/** Senke der Produktion: eine Zeile auf stdout. */
export const stdoutZeile = (zeile: string): void => {
  process.stdout.write(`${zeile}\n`);
};

export interface JsonLogOptions {
  /** Eindeutiger App-Name, z. B. `pulsedeck-backend`. */
  service: string;
  env: LogEnv;
  /** Senke für genau eine Zeile ohne Zeilenumbruch (Produktion: stdout). */
  write: (zeile: string) => void;
  now: () => Date;
}

/**
 * Alle Felder, die je in eine Logzeile gelangen können. Was hier fehlt, wird nie geloggt: Die Zeile wird Feld für
 * Feld aufgebaut, nie per Spread eines fremden Objekts. So rutschen weder Header noch Bodies noch Tokens durch
 * Objekt-Serialisierung ins Log (Logging-Regel §4, §7.3).
 */
export interface LogFelder {
  /** Stabiler, punktgetrennter Schlüssel, z. B. `http.request` oder `auth.login_failed`. */
  event: string;
  outcome?: LogOutcome;
  /** Fester Fehlercode, nie Nutzereingabe. */
  reason?: string;
  requestId?: string;
  ip?: string;
  userId?: string;
  tenantId?: string;
  method?: string;
  /** Routen-Template (`/api/v1/orgs/:orgId/...`), nie der rohe Pfad. */
  route?: string;
  statusCode?: number;
  userAgent?: string;
  durationMs?: number;
  /** Anzahl gedrosselter gleichartiger Ereignisse seit der letzten Zeile dieser Quelle. */
  suppressed?: number;
  /** Klasse eines unbehandelten Fehlers (z. B. `TypeError`), nie seine Meldung: Die kann Nutzerdaten enthalten. */
  errorClass?: string;
}

/** Zentraler JSON-Logger: eine Zeile je Ereignis mit `ts`, `level`, `service`, `env` vorneweg. */
export class JsonLog {
  constructor(private readonly optionen: JsonLogOptions) {}

  /** Schreibt eine Zeile. Ein Fehler der Senke bricht den Aufrufer nie ab (Logging-Regel §5). */
  schreibe(level: LogLevel, felder: LogFelder): void {
    const zeile = JSON.stringify({
      ts: this.optionen.now().toISOString(),
      level,
      service: this.optionen.service,
      env: this.optionen.env,
      event: felder.event,
      outcome: felder.outcome,
      reason: felder.reason,
      requestId: felder.requestId,
      ip: felder.ip,
      userId: felder.userId,
      tenantId: felder.tenantId,
      method: felder.method,
      route: felder.route,
      statusCode: felder.statusCode,
      userAgent: felder.userAgent?.slice(0, USER_AGENT_MAX),
      durationMs: felder.durationMs,
      suppressed: felder.suppressed,
      errorClass: felder.errorClass,
    });
    try {
      this.optionen.write(zeile);
    } catch {
      // Bewusst verworfen: Ohne funktionierende Senke lässt sich der Fehler nirgends melden, und Auth- und
      // Fehlerpfade dürfen am Logging nicht scheitern.
    }
  }
}
