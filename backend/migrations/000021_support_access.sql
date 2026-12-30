-- Up migration
-- Support-Zugriff der Plattformadministration auf eine Organisation: befristet, mit Grund und protokolliert. Während des Zugriffs
-- gibt es eine echte Mitgliedschaft (`members.is_support`), damit alle Fachmodule unverändert arbeiten und die Organisation sie sieht;
-- gültig ist sie nur, solange hier eine offene, nicht abgelaufene Zeile steht (pg.membership-repository.ts).

ALTER TABLE members ADD COLUMN is_support boolean NOT NULL DEFAULT false;

CREATE TABLE support_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
  -- NULL, sobald die Mitgliedschaft entfernt ist (Ende des Zugriffs oder durch einen Administrator der Organisation)
  support_member_id uuid REFERENCES members (id) ON DELETE SET NULL,
  reason text NOT NULL CONSTRAINT support_access_reason_check CHECK (char_length(reason) BETWEEN 3 AND 500),
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz
);
CREATE INDEX idx_support_access_org ON support_access (organization_id, started_at DESC);
CREATE INDEX idx_support_access_member ON support_access (support_member_id);
CREATE INDEX idx_support_access_open ON support_access (expires_at) WHERE ended_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON support_access TO pulsedeck_runtime;

-- Down migration
REVOKE SELECT, INSERT, UPDATE, DELETE ON support_access FROM pulsedeck_runtime;
DROP TABLE support_access;
-- Ohne die Befristung dürfen Support-Mitgliedschaften nicht weitergelten: Konto lösen, Zeile bleibt (evtl. Autor von Beiträgen).
UPDATE members SET user_id = NULL, status = 'Inactive' WHERE is_support;
ALTER TABLE members DROP COLUMN is_support;
