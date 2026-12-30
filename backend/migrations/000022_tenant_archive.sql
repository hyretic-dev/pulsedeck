-- Up migration
-- Mandanten werden nicht gelöscht: `archived_at` sperrt sie (umkehrbar), `anonymized_at` hält fest, dass Personendaten und
-- Freitexte ersetzt sind (nicht umkehrbar, src/platform-admin/anonymisierung.ts). Die Zeilen bleiben für Auswertungen.
ALTER TABLE organizations
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN anonymized_at timestamptz,
  ADD CONSTRAINT organizations_anonymized_check CHECK (anonymized_at IS NULL OR archived_at IS NOT NULL);

-- Down migration
ALTER TABLE organizations DROP CONSTRAINT organizations_anonymized_check, DROP COLUMN anonymized_at, DROP COLUMN archived_at;
