# Architektur- und Betriebsentscheidungen

Gültiger Stand der Entscheidungen, auf die Code und Konfiguration verweisen (IDs `E…`, `O…`, `D…`). Die IDs stammen aus der
Umstellung auf das eigene Backend (Oktober 2026); Begründungen, Prüfprotokolle und der frühere Bestand stehen in der Git-Historie
(Commit `ab6ac6d`, Verzeichnis `docs/migration/`). Lücken in der Nummerierung sind Entscheidungen, die nur die einmalige
Datenübernahme betrafen.

## Entscheidungen

| # | Entscheidung |
|---|---|
| E1 | NestJS-Backend unter `backend/` mit eigener `package.json`, unabhängig vom Angular-Build. |
| E2 | Datenzugriff mit `node-postgres` und handgeschriebenen, parametrisierten Queries; Schema über versionierte SQL-Migrationen (node-pg-migrate). Kein ORM. |
| E3 | API unter `/api/v1`, OpenAPI über `@nestjs/swagger`, DTOs mit `class-validator` (unbekannte Felder werden abgewiesen). |
| E4 | Autorisierung ausschließlich im Backend (Guards/Services), keine Row Level Security. Die Runtime-Rolle der Datenbank hat keine Owner- oder DDL-Rechte; Migrationen laufen mit einer eigenen Rolle. |
| E5 | Nebenwirkungen (Audit, Zähler, Standardrollen/-skills, Besitzerschutz, `updated_at`, Mail-/Push-Aufträge) entstehen in der Transaktion des Moduls, genau einmal oder gar nicht. Keine Trigger. |
| E6 | Echtzeit über SSE statt WebSockets (konkretisiert in E28). |
| E7 | Chatbot: Datenstrom im AI-SDK-Format und Header `x-chat-session-id`. |
| E8 | Zeitgesteuerte Arbeit im Backend-Scheduler, Zeitzone Europe/Berlin (konkretisiert in E29). |
| E9 | Betrieb per Docker Compose: nginx-Frontend, Backend, PostgreSQL 17 mit pgvector, Datei-Volume. PostgreSQL ohne öffentlichen Port; das Backend migriert vor dem Start (schlägt das fehl, startet es nicht). |
| E10 | JWT mit `jose`. |
| E11 | Tests und Implementierung in einem Zug; Nachweis durch tatsächlich ausgeführte Läufe. |
| E12 | Passwörter mindestens 8 Zeichen und höchstens 72 Bytes (Grenze von bcrypt), serverseitig erzwungen. |
| E13 | OpenAPI (`/api/docs`, `/api/docs-json`) nur intern; nginx antwortet von außen mit 404 (siehe E20). |
| E14 | Rate-Limits je E-Mail und IP: Login 5 / 15 min, Mail-Endpunkte (Registrierung, Magic-Link, Reset) 3 / h; konfigurierbar über `RATE_LIMIT_*`. |
| E15 | Datenbank-Pool `PG_POOL_MAX` (Standard 10), Idle-Timeout 30 s, Verbindungs-Timeout 5 s, Schließen beim Shutdown. |
| E16 | Mail-Transport `log` nur in der Entwicklung; mit `NODE_ENV=production` lehnt die Startprüfung ihn ab. |
| E17 | Wartungsendpunkt `POST /api/v1/maintenance/purge-expired-tokens` mit Header `X-Maintenance-Token` (`MAINTENANCE_TOKEN`, leer = 404), timing-sicherer Vergleich. |
| E18 | Fehlervertrag `{ code, message }` mit stabilen Maschinencodes für alle HTTP-Fehler. |
| E19 | Passwort-Login nur mit bestätigter E-Mail (sonst `403 email_not_verified`, unbekannt/falsch bleibt 401). Das Einlösen eines Magic- oder Reset-Links bestätigt die E-Mail. |
| E20 | Zugangsdaten nie in Logs: nginx blockt `/api/docs*` unabhängig von Groß-/Kleinschreibung, das Backend routet case-sensitive, das Access-Log enthält weder Query-String noch Referer. |
| E21 | Rechteauflösung je Mitgliedschaft (siehe „Rechte“). |
| E22 | Verknüpfungs-Token (`connection_token`) verlassen das Backend nie. Feldnamen siehe E32. |
| E23 | Mandantenkern: Rolle muss zur Organisation gehören (Verbund-FK), höchstens eine Mitgliedschaft je Konto und Organisation, `members.email` als `citext`; Mitglieder ohne Konto werden nur über eine **bestätigte** E-Mail verknüpft. |
| E24 | Mails werden asynchron über die Outbox zugestellt; Fehler werden ohne Link, Token und Empfänger geloggt. Links tragen ihren Zweck (`/auth/callback?type=verify\|magic\|reset&token=…`) und gelten 24 Stunden. Mailtexte in „du“-Form. |
| E25 | Schutz vor Kontoenumeration über die Antwortzeit: Platzhalter-Hash bei unbekannter E-Mail, Hash vor dem Nachschlagen, Mindestantwortzeit `AUTH_MIN_RESPONSE_MS` (200 ms); E-Mails werden getrimmt und kleingeschrieben. |
| E26 | Dateien im Docker-Volume `files-data`, Schlüssel `<orgId>/<fileId>`; Port `ObjectStorage` bleibt austauschbar (S3 möglich). Byte-Abruf nur nach Sichtbarkeitsprüfung, signierte Download-Links 5 Minuten, `public`-Dateien ohne Anmeldung, `nosniff` und Sandbox-CSP, Upload-Grenze `MAX_UPLOAD_MB` (25). |
| E27 | Rechte-Entscheidungen D1-D8 (siehe „Rechte“). |
| E28 | Echtzeit `GET /orgs/:orgId/realtime?tables=…`: Impulse ohne Nutzdaten über `pg_notify` in derselben Transaktion, Mitgliedschaft alle 60 s neu geprüft, `resync` nach Reconnect, höchstens 5 Verbindungen je Nutzer. Der Client lädt über die normale API nach. |
| E29 | Hintergrundarbeit im Backend-Prozess, beansprucht über `scheduler_state` (jede Aufgabe läuft bei mehreren Instanzen genau einmal): Ticks alle 15 s für Mail-Outbox, Push und Indexaufträge, Newsletter nach `APP_TIMEZONE`, täglich Wissens-Stammdaten, stündlich Wartung. SMTP je Organisation mit verschlüsseltem Passwort (`SECRETS_ENCRYPTION_KEY`, AES-256-GCM) und SSRF-Schutz (`SMTP_ALLOW_PRIVATE_HOSTS`). Abschalten mit `JOBS_ENABLED=false`. |
| E30 | KI/RAG über Mistral (`mistral-embed` mit 1024 Dimensionen, `mistral-small-latest`); Rechtefilter in SQL vor dem Modellaufruf, Werkzeuge mit den Rechten des Aufrufers. Ohne `MISTRAL_API_KEY` antworten die KI-Endpunkte 503. |
| E31 | Frontend-Sitzung im `localStorage` (`pulsedeck.session`), ein Refresh über alle Tabs (Web Lock), bei 401 genau eine Erneuerung, Tokens werden nach dem Einlösen aus der URL entfernt. |
| E32 | Fachmodule liefern die Felder in snake_case wie die Angular-Modelle; berechnete Werte (`isAdmin`, `permissions`, `isPlatformAdmin`) in camelCase. Das Frontend beschränkt Nutzdaten vor dem Senden per `pick(…)`. |
| E35 | `READ_ONLY=true` am Frontend-Container: schreibende API-Aufrufe → 503 `read_only`; Login, Refresh, Logout und `check-email` bleiben möglich. |
| E36 | Native Apps: API-Adresse über `npm run build:mobile` (in `app/`) (`PULSEDECK_API_URL`); das Backend erlaubt nur die in `CORS_ORIGINS` genannten Ursprünge (exakt, ohne Credentials). |
| E39 | Produktivbetrieb auf Coolify mit `docker-compose.coolify.yml` (eine Datei, keine Host-Ports, keine eigenen Netze, keine Bind-Mounts). Anleitung: `docs/betrieb/coolify.md`. |
| E40 | **Keine Selbstlöschung** (Betreiber 2026-10-17): Mitglieder entfernt der Vorstand der Organisation, Konten werden auf Anfrage gelöscht. Selbst bedienbar sind nur der Datenexport `GET /api/v1/me/export` (Art. 15/20; ohne Hashes, Tokens und Push-Schlüssel; jede Tabelle mit `member_id` muss in `account.service.ts` stehen, ein Test prüft das gegen das Schema) und das Löschen des eigenen KI-Chatverlaufs `DELETE /orgs/:orgId/chat/history`. |
| E41 | **Sicherheits-Header am Reverse Proxy** (`nginx.conf`, erledigt O16): CSP `script-src 'self'` ohne Inline-Skripte (Build ohne `inlineCritical`, sonst blockiert die CSP das `onload` des Stylesheets), `style-src 'unsafe-inline'` für Angular/PrimeNG, `img-src https:` für Logos per URL, `connect-src 'self'`, `frame-ancestors 'self'`; dazu `Referrer-Policy` und `Permissions-Policy`. Browser-Smoke prüft: keine CSP-Verstöße in der Konsole. |
| E42 | **Belegung** (`backend/src/bookings/`, Migration `000019`): ein Plan je Ort oder Gegenstand, Rollen je Plan (Leitung, Verwaltung, Buchende) unabhängig von den Organisationsrollen, Organisations-Admins sind in jedem Plan Leitung. Zwei **angenommene** Buchungen eines Plans überschneiden sich nie (Exclusion Constraint `btree_gist` auf `tstzrange`, Rückfall hinter der Plansperre im Service → `409 booking_conflict`); offene Anfragen sind Planungszeiten und dürfen sich überschneiden. Zeiten sind volle Stunden in Europe/Berlin (DB speichert `timestamptz`), Annehmen lehnt überschneidende Anfragen in derselben Transaktion ab. Titel und Öffentlichkeit einer mit einem Termin verknüpften Buchung kommen beim Lesen per JOIN aus dem Termin (`bookings.event_id`, höchstens eine wirksame Buchung je Termin). |
| E43 | **Feiertage** werden lokal mit `feiertagejs` berechnet (Frontend und Backend je mit eigener Kopie des Wrappers und denselben Testfällen; keine externe API wegen CSP und Datenschutz). Bekannte Lücke der Bibliothek: Der Reformationstag in HB/HH/NI/SH gilt dort schon vor seiner Einführung 2018; für Buchungen ab 2025 ohne Folgen. |
| E44 | **Logging nach `.agents/rules/security-logging.md`** (Betreiber 2026-12-18): Das Backend schreibt ausschließlich JSON-Zeilen über den zentralen Logger (`backend/src/common/json-log.ts`) mit den Feldnamen der Regel (`ts`, `level`, `service`, `env`, `event`, …). Das Zugriffslog ist `event: http.request` und trägt das Routen-Template statt des Pfads, weil Pfad-Parameter Zugangsdaten tragen können (E20). Sicherheitsereignisse laufen über `SecurityLog` (`backend/src/common/security-log.ts`), mit Client-IP und gedrosselt. **Client-IP:** nginx übernimmt `X-Forwarded-For` nur von Proxys aus privaten Netzen (Traefik, Docker; Modul `real_ip`) und reicht allein die ermittelte IP ans Backend weiter (`trust proxy 1`). **Aufbewahrung:** volle IP-Adressen höchstens 30 Tage, was länger bleiben muss, ohne oder mit gekürzter IP; umgesetzt wird die Frist mit einem Log-Speicher (Loki/Axiom), bis dahin Größenrotation je Container (10 MB × 5 Dateien). |
| E45 | **Admin-Bereich und Support-Zugriff** (Betreiber 2026-12-30): Die Plattform wird unter `/admin` verwaltet (`app/src/app/features/admin/`, `backend/src/platform-admin/`): eigene Anmeldung, Mandanten anlegen, ändern, archivieren und anonymisieren, Mitglieder ansehen, Kennzahlen, Feedback, Protokoll. Das Admin-Konto ist in keiner Organisation Mitglied und wird per `create-admin.main.js` angelegt; E-Mail-Adresse und Passwort sind in der Oberfläche änderbar. **Support** ist eine befristete Mitgliedschaft mit Admin-Rechten (`members.is_support`, Tabelle `support_access`, Migration `000021`): 30 Minuten bis 4 Stunden, mit Pflichtangabe des Grundes, sichtbar als „PulseDeck Support“ ohne Anmeldeadresse und im Protokoll der Organisation. Wirksam ist sie nur, solange der Zugriff offen, nicht abgelaufen und das Konto Plattform-Admin ist; das prüft jede Anfrage (`pg.membership-repository.ts`), nicht erst der Aufräumlauf. Support zählt nicht zum Mitgliederlimit, zu Statistiken und Empfängerlisten. **Mandanten werden nie gelöscht** (Betreiber 2026-12-30), Migration `000022`: *Archivieren* (`archived_at`, umkehrbar) sperrt Mitgliedschaften, öffentliche Seiten, Kalender-Abos, Push und Newsletter und behält alle Daten. *Anonymisieren* (`anonymized_at`, nur aus dem Archiv, Kürzel als Bestätigung, nicht umkehrbar) ersetzt Personendaten und Freitexte durch Konstanten, entfernt Dateiinhalte und technische Kopien (Suchindex, Mail- und Push-Warteschlange) und behält Zeilen, Zeitpunkte, Zahlen und Verknüpfungen für Auswertungen. Konten im Mandanten werden durch gesperrte Pseudonyme ersetzt; das echte Konto bleibt nur, wenn es in einer anderen Organisation gebraucht wird. Regeln je Spalte: `anonymisierung.ts`, ein Test prüft sie gegen das Schema. Archivierte Mandanten bleiben in Kennzahlen und Herkunft enthalten, interne (Demo, Piloten) werden nicht anonymisiert. Datenbank-Backups enthalten die Daten bis zu ihrem Ablauf. |
| E46 | **Härtung von Admin-Bereich und Kontozugang** (Prüfung 2026-12-30): **Weitergabe-Links** (`members/:id/magic-link`) melden an, bestätigen aber die E-Mail-Adresse nicht. Konten mit unbestätigter Adresse kommen nur in eine einzige Organisation, nie als Besitzer (`pg.membership-repository.ts`, bei jeder Anfrage), und können weder Passwort setzen noch Organisation anlegen oder Daten exportieren. Für Besitzer und Konten anderer Organisationen entsteht kein Link, für Administratoren nur durch Administratoren. **Einladung und erste Bestätigung per Link** verwerfen Passwort und Sitzungen von vorher (vorab registrierte Konten). **Zugriffstokens** tragen `auth_users.token_version` (Migration `000023`) und enden bei Passwortwechsel, Zurücksetzen und Bestätigung sofort. Die Abfrage des aktuellen Passworts ist je Konto begrenzt (wie der Login). Admin-Konten: mindestens 12 Zeichen, Abmeldung nach 12 Stunden ohne Aktivität, abgewiesene Zugriffe als `authz.denied` im Sicherheitslog. Den Support-Zugang kann eine Organisation nur entfernen, nicht bearbeiten. Regressionstests: `sicherheit.integration.spec.ts`. |
| E47 | **Zweiter Faktor für den Admin-Bereich** (Betreiber 2026-12-30): TOTP (RFC 6238, `backend/src/auth/totp.ts`, `mfa.service.ts`, Migration `000024`), Pflicht für jedes Konto mit `is_platform_admin`. Der Nachweis hängt an der Sitzung (`mfa` im Zugriffstoken und in `refresh_tokens`), nicht an der Art der Anmeldung: Passwort, Anmelde-Link und Passwort-Reset ergeben nur eine Sitzung ohne Faktor, die `PlatformAdminGuard` (`/platform/*`) und `OrgGuard` (Support-Zugriff) mit `mfa_required` abweisen. Einrichten verlangt das Passwort, Gerätewechsel und neue Codes zusätzlich den bestandenen Faktor. Geheimnisse sind mit `SECRETS_ENCRYPTION_KEY` verschlüsselt, zehn Wiederherstellungscodes liegen als Hash vor, jeder Code gilt einmal. Grenzen je Konto: wie der Login, dazu 20 Versuche am Tag. Abschalten geht nur auf dem Server (`create-admin.main.js --reset-2fa`). |
| E48 | **Admin-Konto aus der Umgebung** (Betreiber 2026-12-30): Der Entrypoint übernimmt nach den Migrationen `PLATFORM_ADMIN_EMAIL` und `PLATFORM_ADMIN_PASSWORD` (`create-admin.main.js --from-env`) genau einmal je Wertepaar; `platform_admin_env` (Migration `000025`) hält das zuletzt übernommene Paar nur als bcrypt-Hash. Ein vorhandenes Konto mit der Adresse wird zum Admin-Konto mit neuem Passwort, der zweite Faktor bleibt. Deployments setzen so keine geänderten Zugangsdaten zurück, eine Korrektur in Coolify wirkt aber. Die erste Fassung („nur solange es kein Admin-Konto gibt“) ignorierte die Werte stillschweigend, wenn schon ein Konto das Merkmal hatte. Fehler stehen im Log und halten den Start nicht auf. |
| O2 | Sitzungen nur per Bearer-JWT: kurzlebiges Access-Token, serverseitig rotierbares und widerrufbares Refresh-Token. Keine Cookies, kein CSRF-Transport. |
| O4 | Mail über `MAIL_TRANSPORT=smtp` oder `resend`; produktiv IONOS-SMTP (`mailer@pulsedeck.de`). |
| O10 | Nur das Backend hat ausgehenden Netzzugang (Netz `egress`); PostgreSQL bleibt im internen Netz. |

## Rechte

**Auflösung je Mitgliedschaft (E21, `backend/src/tenancy/permissions.ts`)** - immer an Konto **und** Organisation gebunden:

- `isAdmin` = Besitzer der Organisation **oder** Rolle mit `is_system_admin` **oder** `app_role = admin`.
- `hasPermission(key)` = `isAdmin` **oder** `app_role = committee` **oder** `key` in den Rechten der Rolle **oder** im Rechte-Array des Mitglieds.
- Schlüssel: `feed:create`, `feed:approve`, `wiki:edit`, `events:create`, `contacts:edit`, `view_issue_tracker`.
- Unsichtbar → 404, sichtbar aber nicht erlaubt → 403; fremde und unbekannte Organisation sind nicht unterscheidbar (403).

**D1-D8 (E27):**

| ID | Regel |
|---|---|
| D1 | Plattform-Administrator über `auth_users.is_platform_admin`; `/platform/*` hinter `PlatformAdminGuard`. Vorgesehen ist ein eigenes Konto ohne Mitgliedschaft, nur für den Admin-Bereich (E45). |
| D2 | Status `Inactive`/`Pending` entzieht keinen Zugriff. |
| D3 | `committee` hat alle Rechte-Schlüssel, ist aber kein Admin. |
| D4 | Anonym lesbar sind nur: öffentliche Organisationsseite, als öffentlich markierte Termine, `public`-Dateien, iCal (Token oder öffentlicher Feed), Sitemap und `robots.txt` sowie die **öffentliche Belegung**: Pläne mit öffentlicher Anzeige und deren angenommene, öffentliche Buchungen mit Titel und Zeitraum (`/public/organizations/:slug/booking-calendars`), nie Namen, Notizen, offene oder interne Buchungen. |
| D5 | Schreiben braucht Anmeldung und Mitgliedschaft; anonym nur Analytics-Ereignisse und Feedback (rate-limitiert). |
| D6 | Jedes bestätigte Konto darf Organisationen anlegen, ohne Quote. |
| D7 | Präsenz: Name und Rollen kommen serverseitig aus der Mitgliedschaft, vom Client nur der Pfad; die Liste „online“ (5 Minuten) sehen Admins der Organisation, der Plattform-Admin alle. |
| D8 | Web-Push mit VAPID aus der Umgebung; Empfänger nach Sichtbarkeit des Termins/Beitrags, Endpunkt-Allowlist. |

**Regeln je Bereich** (jede Zeile mit Negativtests gegen echtes PostgreSQL in `*.integration.spec.ts`):

| Bereich | Lesen | Schreiben |
|---|---|---|
| Organisation | öffentlich nur das Seiten-DTO (Name, Slug, Logo, Beschreibung, Farbe, Branding), sonst Mitglieder | Anlegen mit dem Aufrufer als Besitzer (atomar mit Standardrollen/-skills); Einstellungen Admin |
| Rollen | Mitglieder | Admin |
| Mitglieder | Mitglieder | eigene Zeile nur Profilfelder; `app_role`, `role_id`, `permissions`, `status`, Verknüpfung nur Admin; Schutz von Besitzer und letztem Admin |
| Skills | Mitglieder | Admin bzw. eigene Skills |
| Arbeitsgruppen (`working_groups`, `working_group_members`, `ag_memberships`) | Mitglieder | Admin oder AG-Leitung; Selbst-Beitritt nur in AGs der eigenen Organisation |
| Termine, Anmeldungen, Helferslots, Gast-Organisationen | öffentlich nur mit `public` in `allowed_roles`, sonst Mitglieder mit passender Rolle/AG | `events:create`; Anmeldung nur eigene; Slot-Kapazität atomar; **Ort reservieren** (`booking_calendar_id`, nur „Vor Ort“, Plan der Art Ort, Endzeit Pflicht): Termin und Buchung in einer Transaktion, Leitung und Verwaltung angenommen, Buchende als Anfrage, Terminserien mit Ort nur die Leitung des Plans und alles oder nichts bei belegten Daten; Datum und Uhrzeit ändern nur mit Rolle im Plan (sonst 403), die Buchung zieht mit (Buchende: wieder offen); Ort entfernen oder wechseln storniert, Termin löschen entfernt die Buchung |
| Belegung (`booking_calendars`, `booking_calendar_members`, `bookings`, `booking_series`) | Plan: alle Mitglieder. Buchung: alle Mitglieder sehen angenommene und offene Zeiträume; **Titel, Notiz und Person** nur für die Person selbst, Verwaltung und Leitung, bei verknüpften Buchungen für wer den Termin sehen darf, sonst für Personen mit Rolle im Plan, angenommene öffentliche Buchungen für alle Mitglieder, sonst „Belegt“; abgelehnte und stornierte nur Person, Verwaltung, Leitung. Rollen im Plan: nur Leitung. Anonym: siehe D4 | **Plan** anlegen und löschen: Administratoren (wer anlegt, ist Leitung). **Leitung**: Einstellungen, Rollen im Plan, Serien (anlegen, umbenennen, beenden). **Verwaltung**: Anfragen annehmen und ablehnen, direkt eintragen (gilt sofort), jede Buchung bearbeiten und löschen (verknüpfte folgen dem Termin: `409 booking_linked`). **Buchende**: anfragen, eigene Anfrage zurückziehen, eigene Buchung stornieren. Mitglieder ohne Rolle fragen nur an, wenn die Leitung „alle Mitglieder dürfen anfragen“ eingeschaltet hat. Mails (Outbox) bei neuer Anfrage und bei Entscheidungen |
| Feed, Umfragen, Gelesen-Status | nach Freigabe und Sichtbarkeit | `feed:create`, Freigabe `feed:approve`; eine Stimme je Mitglied |
| Wiki | öffentlich (`Published` + `public`) bzw. nach `allowed_roles`/AG | `wiki:edit`; löschen committee oder Admin |
| Kontakte | Mitglieder (globale Kontakte: alle Mitglieder) | `contacts:edit`; globale nur Plattform-Admin |
| Dateien, Ordner | Sichtbarkeit `public/member/committee/admin/ag-only`, auch beim Byte-Abruf | Hochladende Person oder Admin; Ordnerzyklen verhindert |
| Wissensbasis, Chat | Rechtefilter vor dem Modellaufruf; nur eigene Chat-Sitzungen | nur das Backend |
| Newsletter | Admin; SMTP-Passwort nie ausgeliefert | Admin |
| Onboarding, Aufgaben | eigene | eigene |
| Mandanten (alle), Support-Zugriff | Plattform-Admin | Plattform-Admin; Inhalte eines Mandanten nur mit laufendem Support-Zugriff (E45) |
| Audit, Analytics | Admin der eigenen Organisation, Plattform-Admin alle | nur das Backend (Analytics auch anonym) |
| Feedback | `view_issue_tracker` je Organisation, Plattform-Admin alle | anonym einreichen |

## Offen

| # | Punkt |
|---|---|
| O12 | Datenschutzerklärung nach bestem Wissen erstellt (2026-10-17: Hetzner Nürnberg, IONOS, Mistral, Rollen Plattform/Organisation, Art. 9); **juristische Prüfung steht aus**, ebenso Verträge zur Auftragsverarbeitung mit Hetzner, IONOS, Mistral und den Organisationen sowie eine feste Löschfrist für Server-Logs. |
| O14 | Native Apps auf einem echten Gerät prüfen (Ursprung, CORS, SSE im WebView). |
| O15 | Abhängigkeitsfunde: `xlsx` 0.18.5 (Prototype Pollution beim Mitglieder-Import, gepflegte Version nur vom SheetJS-CDN), `@nestjs/swagger` → `js-yaml` (Fix erst mit Major 12). |
| O17 | PDF-Verarbeitung (`pdf-parse`) läuft im Backend-Prozess; Isolierung wäre ein Ausbau. |
| O19 | Release eines Backend-Images: `docker-release.yml` veröffentlicht nur das Frontend-Image. |
| - | Betreiber-Bestätigung von D1-D8, E19 und E26; Egress-Allowlist (O10); globales Login-Limit je E-Mail hinter einem zusätzlichen Proxy (E14). |
| - | OAuth-Anmeldung ist nicht umgesetzt (es gab keine OAuth-Konten). |
