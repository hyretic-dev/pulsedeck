-- Up migration
-- Zuletzt übernommene Werte aus PLATFORM_ADMIN_EMAIL und PLATFORM_ADMIN_PASSWORD (nur als bcrypt-Hash): Der Start übernimmt sie genau
-- einmal und erst nach einer Änderung wieder, sonst setzte jedes Deployment geänderte Zugangsdaten zurück (E48).
CREATE TABLE platform_admin_env (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  fingerprint text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON platform_admin_env TO pulsedeck_runtime;

-- Down migration
DROP TABLE platform_admin_env;
