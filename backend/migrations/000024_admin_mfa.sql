-- Up migration
-- Zweiter Faktor der Plattformadministration (TOTP, RFC 6238). Die Geheimnisse sind mit SECRETS_ENCRYPTION_KEY verschlüsselt,
-- Wiederherstellungscodes liegen nur als Hash vor. `refresh_tokens.mfa`: Die Sitzung hat den zweiten Faktor bestanden.

CREATE TABLE auth_mfa (
  user_id uuid PRIMARY KEY REFERENCES auth_users (id) ON DELETE CASCADE,
  secret text,
  -- Neues Geheimnis bis zur Bestätigung mit einem Code; das bisherige gilt so lange weiter
  pending_secret text,
  -- Zuletzt benutzter Zeitschritt: Jeder Code gilt nur einmal
  last_step bigint NOT NULL DEFAULT 0,
  activated_at timestamptz
);

CREATE TABLE auth_recovery_codes (
  user_id uuid NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);

ALTER TABLE refresh_tokens ADD COLUMN mfa boolean NOT NULL DEFAULT false;

GRANT SELECT, INSERT, UPDATE, DELETE ON auth_mfa, auth_recovery_codes TO pulsedeck_runtime;

-- Down migration
ALTER TABLE refresh_tokens DROP COLUMN mfa;
DROP TABLE auth_recovery_codes;
DROP TABLE auth_mfa;
