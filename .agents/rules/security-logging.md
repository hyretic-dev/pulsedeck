---
description: Verbindliche Regel Security- & Audit-Logging - serverseitig, strukturiertes JSON, festes Schema, Pflicht-Events, Ausschlussliste, Schutz vor Log-Flooding
globs: backend/src/**/*.ts,app/src/**/*.ts
alwaysApply: false
---

# Verbindliche Regel: Security- & Audit-Logging

## 1. Grundprinzip
- Security- und Audit-Events werden ausschließlich serverseitig (Backend / Trust Boundary) geloggt.
- Logs müssen maschinenlesbar sein, damit Monitoring-Systeme (z. B. CrowdSec, Loki, Axiom) sie ohne fragile Regex-Muster parsen und alarmieren können.
- Nutze einen zentralen, strukturierten JSON-Logger (ein JSON-Objekt pro Zeile auf `stdout`/`stderr`). Kein `console.log`/`console.error` im produktiven Code.

## 2. Pflicht-Schema (feste Feldnamen)
Jedes Sicherheits-Event enthält – soweit im Kontext vorhanden – exakt diese Felder:
- `ts`: ISO-8601-Zeitstempel in UTC
- `level`: `info` | `warn` | `error`
- `service`: Eindeutiger App-Name (z. B. `billing-api`)
- `env`: `production` | `staging` | `development`
- `event`: Stabiler, punktgetrennter Event-Key (siehe Abschnitt 3)
- `outcome`: `success` | `denied` | `failure`
- `requestId`: Korrelations-ID pro Request (z. B. aus Request-Kontext/Header, serverseitig validiert/generiert)
- `ip`: Client-IP aus der korrekt konfigurierten `trust proxy`-Auswertung (niemals blind rohe `X-Forwarded-For`-Header vertrauen)
- `userId` / `tenantId`: Interne IDs (keine E-Mail-Adresse, kein Klarname im Standard-Event)
- `method`: HTTP-Methode oder Transport (`HTTP`, `WS`, `GRAPHQL`, `JOB`)
- `route`: Route-Template (z. B. `/api/users/:id`), **niemals** rohe URLs mit Query-Strings oder Tokens
- `statusCode`: HTTP-Statuscode (falls zutreffend)
- `reason`: Kurzer, fester Fehlercode (z. B. `invalid_password`, `expired_token`, `missing_role`, `invalid_hmac`) – kein ungefilterter User-Input
- `userAgent`: Gekürzt (z. B. max. 200 Zeichen)

## 3. Pflicht-Events (müssen geloggt werden)
Prüfe bei jeder Implementierung oder Änderung, ob einer dieser Pfade betroffen ist, und stelle das Event sicher:
- **Authentifizierung (`auth.*`):** `auth.login_success`, `auth.login_failed`, `auth.logout`, `auth.token_invalid`, `auth.token_reuse`, `auth.password_reset_requested`, `auth.password_reset_completed`, `auth.mfa_failed`
- **Autorisierung (`authz.*`):** `authz.denied` (403/Guard-Ablehnung), `authz.tenant_mismatch` (Versuch, fremde Tenant-/Ressourcen-IDs abzurufen)
- **Administration & Rechte (`admin.*`):** `admin.role_changed`, `admin.user_created`, `admin.user_deleted`, `admin.api_key_created`, `admin.api_key_revoked`, `admin.config_changed`
- **Missbrauch & Eingaben (`security.*`):** `security.rate_limited` (429), `security.csrf_failed`, `security.webhook_signature_invalid`, `security.upload_rejected`, `security.suspicious_input` (z. B. wiederholte ungültige Schema-Anfragen auf sensiblen Endpoints)
- **Kritische Datenaktionen (`data.*`):** `data.export`, `data.bulk_delete`, `data.sensitive_read` (falls zutreffend)
- **Systemfehler (`system.*`):** `system.unhandled_error` (Exception-Filter mit `requestId`, `route`, `statusCode`, Fehlerklasse; Stacktrace nur serverseitig im Error-Log, niemals in der HTTP-Antwort)

## 4. Harte Ausschlussliste (DARF NIEMALS ins Log)
- Passwörter, Hashes, Reset-/Invite-/Verification-Tokens, Einmalcodes (OTP/MFA)
- `Authorization`-, `Cookie`- und `Set-Cookie`-Header, Session-IDs, JWTs, API-Keys, HMAC-Secrets, DB-Connection-Strings
- Vollständige Request- oder Response-Bodies
- Unbereinigte Query-Strings (können Tokens oder Suchbegriffe enthalten)
- Rohe personenbezogene Daten, die nicht für den Zweck nötig sind (z. B. Zahlungsdaten, Ausweisnummern, Klartext-E-Mails bei fehlgeschlagenen Logins – wenn überhaupt für Korrelation nötig, nur mit festem Hash/HMAC pseudonymisieren)
- Unmaskierter User-Input in Freitext-Meldungen (Verhinderung von Log-Injection und Log-Bloat)

Hinweis DSGVO: IP-Adressen sind personenbezogene Daten. Begrenze den Zugriff auf Logs streng und plane kurze, zweckgebundene Aufbewahrungsfristen (z. B. 14–30 Tage im Betriebs-Monitoring) ein.

## 5. Schutz vor Log-Flooding & Seiteneffekten
- Kein ungebremstes `warn`/`error`-Logging für jeden einzelnen anonymen 404-Scanner-Request auf App-Ebene (Traffic-Scans werden im Reverse Proxy / CrowdSec erfasst).
- Bei hochfrequenten Security-Events (z. B. fehlgeschlagene Token-Prüfung, Rate-Limits) Log-Rate-Limits oder Aggregation vorsehen, damit ein Angreifer nicht durch Logs die Disk oder das Log-Budget füllt.
- Bei Sicherheitsfehlern keine Unterscheidung nach außen leaken (z. B. generische Fehlermeldung an den Client), aber im internen Log den präzisen `reason`-Code festhalten.
- Logging darf bei einem Transportfehler nicht den gesamten Auth-/Exception-Handler unkontrolliert zum Absturz bringen (außer es ist explizit ein revisionssicheres Audit-Write mit Fail-Closed-Anforderung).

## 6. Frontend-Regel (Angular / SPA)
- Kein `console.log`/`console.debug` für Auth-Zustände, Tokens, User-Objekte oder interne Fehlerdetails in Produktions-Builds.
- Keine Tokens, Passwörter oder vollständigen Formularinhalte an Error-Tracking-/Telemetry-Dienste (z. B. Sentry) senden – vor dem Versand explizit filtern (`beforeSend`).
- Sicherheitsrelevante Aktionen werden nicht über Frontend-Events gemessen, sondern im zuständigen Backend-Endpoint geloggt.

## 7. Pflicht-Check bei Codeänderungen
Prüfe vor Abschluss jeder Änderung an Controllern, Guards, Auth-Flows, Webhooks, Uploads, Admin-Funktionen oder Error-Filtern:
1. Ist der zentrale JSON-Logger statt `console.*` verwendet?
2. Werden alle zutreffenden Events aus Abschnitt 3 mit den Pflichtfeldern aus Abschnitt 2 emittiert?
3. Ist garantiert, dass kein Feld aus Abschnitt 4 (Secrets/Tokens/Bodies/Query-Strings) durch Objekt-Serialisierung versehentlich mitgeloggt wird?
4. Sind `trust proxy` und IP-Ermittlung konsistent konfiguriert?
Wenn etwas davon fehlt, behebe die Ursache direkt im zentralen Logger/Guard/Interceptor statt mit Copy-Paste in einzelnen Methoden.
