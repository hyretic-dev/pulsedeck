-- Up migration
-- Entwertet ausgestellte Zugriffstokens sofort (Passwortwechsel, Bestätigung der Adresse, Rücksetzen): Das Token trägt die Version,
-- mit der es ausgestellt wurde; stimmt sie nicht mehr mit dem Konto überein, ist es ungültig (jwt-auth.guard.ts).

ALTER TABLE auth_users ADD COLUMN token_version integer NOT NULL DEFAULT 0;

-- Down migration
ALTER TABLE auth_users DROP COLUMN token_version;
