import { JsonLog, type JsonLogOptions, type LogLevel, type LogOutcome } from './json-log';

/** Event-Keys der Logging-Regel (§3, `.agents/rules/security-logging.md`). Neue Ereignisse nur hier ergänzen. */
export type SecurityEventKey =
  | 'auth.login_success'
  | 'auth.login_failed'
  | 'auth.logout'
  | 'auth.token_invalid'
  | 'auth.token_reuse'
  | 'auth.password_reset_requested'
  | 'auth.password_reset_completed'
  | 'auth.mfa_failed'
  | 'auth.mfa_success'
  | 'authz.denied'
  | 'authz.tenant_mismatch'
  | 'admin.role_changed'
  | 'admin.user_created'
  | 'admin.user_deleted'
  | 'admin.api_key_created'
  | 'admin.api_key_revoked'
  | 'admin.config_changed'
  | 'admin.credentials_changed'
  | 'admin.tenant_created'
  | 'admin.tenant_updated'
  | 'admin.tenant_archived'
  | 'admin.tenant_restored'
  | 'admin.tenant_anonymized'
  | 'admin.support_started'
  | 'admin.support_ended'
  | 'security.rate_limited'
  | 'security.csrf_failed'
  | 'security.webhook_signature_invalid'
  | 'security.upload_rejected'
  | 'security.suspicious_input'
  | 'data.export'
  | 'data.bulk_delete'
  | 'data.sensitive_read'
  | 'system.unhandled_error';

/**
 * Feste Fehlercodes für `reason`; nie Nutzereingabe. Entsprechen den Maschinencodes der API, wo es sie gibt, sind aber
 * genauer: Nach außen bleibt z. B. jede fehlende Berechtigung `forbidden` (Logging-Regel §5).
 */
const SECURITY_REASONS = [
  'invalid_credentials',
  'account_blocked',
  'email_not_verified',
  'session_invalid',
  'link_invalid',
  'invalid_current_password',
  'invalid_token',
  'unknown_account',
  'not_a_member',
  'missing_membership',
  'missing_role',
  'missing_permission',
  'mfa_required',
  'mfa_invalid',
] as const;
export type SecurityReason = (typeof SECURITY_REASONS)[number];

/** Übernimmt einen Maschinencode nur, wenn er ein bekannter Grund ist. */
export function alsSecurityReason(code: string): SecurityReason | undefined {
  return SECURITY_REASONS.find((grund) => grund === code);
}

export interface SecurityEvent {
  event: SecurityEventKey;
  outcome: LogOutcome;
  reason?: SecurityReason;
  requestId?: string;
  /** Client-IP aus `request.ip` (trust proxy), nie aus rohen Headern. */
  ip?: string;
  userId?: string;
  tenantId?: string;
  method?: string;
  route?: string;
  statusCode?: number;
  userAgent?: string;
  /** Nur bei `system.unhandled_error`. */
  errorClass?: string;
}

/** Höchstens `max` gleichartige Zeilen je Quelle und Fenster (Logging-Regel §5). */
export interface Drossel {
  max: number;
  fensterMs: number;
  /**
   * Höchstzahl gleichzeitig verfolgter Quellen. Darüber hinaus zählen neue Quellen gemeinsam (je Event eine
   * Sammelquelle `*`), damit eine Flut aus vielen IPs weder den Speicher noch das Log füllt.
   */
  maxQuellen: number;
}

export interface SecurityLogOptions extends JsonLogOptions {
  drossel: Drossel;
}

const STUFE: Readonly<Record<LogOutcome, LogLevel>> = { success: 'info', denied: 'warn', failure: 'error' };

interface Fenster {
  beginn: number;
  anzahl: number;
  unterdrueckt: number;
}

/**
 * Sicherheits- und Audit-Ereignisse als JSON-Zeilen mit dem festen Schema der Logging-Regel. Gleichartige Ereignisse
 * (Event und Quelle) werden gedrosselt, damit ein Angreifer nicht über Logs Platte oder Log-Budget füllt; die Zahl der
 * unterdrückten Zeilen steht als `suppressed` in der nächsten Zeile dieser Quelle.
 */
export class SecurityLog {
  private readonly log: JsonLog;
  private readonly fenster = new Map<string, Fenster>();

  constructor(private readonly optionen: SecurityLogOptions) {
    this.log = new JsonLog(optionen);
  }

  schreibe(ereignis: SecurityEvent): void {
    const unterdrueckt = this.zaehle(ereignis);
    if (unterdrueckt === null) return;
    this.log.schreibe(STUFE[ereignis.outcome], unterdrueckt > 0 ? { ...ereignis, suppressed: unterdrueckt } : ereignis);
  }

  /** Zahl der zuvor unterdrückten Zeilen, wenn dieses Ereignis geschrieben wird; `null`, wenn es gedrosselt wird. */
  private zaehle(ereignis: SecurityEvent): number | null {
    const jetzt = this.optionen.now().getTime();
    const schluessel = this.schluessel(ereignis, jetzt);
    const laufend = this.fenster.get(schluessel);
    if (!laufend || jetzt - laufend.beginn >= this.optionen.drossel.fensterMs) {
      // Löschen vor dem Setzen hält die Map nach Fensterbeginn sortiert (Einfügereihenfolge), siehe `schluessel`.
      this.fenster.delete(schluessel);
      this.fenster.set(schluessel, { beginn: jetzt, anzahl: 1, unterdrueckt: 0 });
      return laufend?.unterdrueckt ?? 0;
    }
    if (laufend.anzahl < this.optionen.drossel.max) {
      laufend.anzahl++;
      return 0;
    }
    laufend.unterdrueckt++;
    return null;
  }

  /**
   * Quelle des Ereignisses; ist die Höchstzahl erreicht, erst abgelaufene Fenster freigeben, sonst die Sammelquelle.
   * Die Map ist nach Fensterbeginn sortiert: Das Aufräumen endet am ersten noch laufenden Fenster und kostet unter
   * einer Flut nicht je Ereignis einen Durchlauf über alle Quellen.
   */
  private schluessel(ereignis: SecurityEvent, jetzt: number): string {
    const eigener = `${ereignis.event}|${ereignis.ip ?? ereignis.userId ?? '-'}`;
    if (this.fenster.has(eigener) || this.fenster.size < this.optionen.drossel.maxQuellen) return eigener;
    for (const [schluessel, fenster] of this.fenster) {
      if (jetzt - fenster.beginn < this.optionen.drossel.fensterMs) break;
      this.fenster.delete(schluessel);
    }
    return this.fenster.size < this.optionen.drossel.maxQuellen ? eigener : `${ereignis.event}|*`;
  }
}
