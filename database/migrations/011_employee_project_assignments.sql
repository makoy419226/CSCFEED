CREATE TABLE IF NOT EXISTS cscfeed.account_project_assignments (
  account_id bigint NOT NULL REFERENCES cscfeed.accounts(id) ON DELETE CASCADE,
  project_id bigint NOT NULL REFERENCES cscfeed.projects(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, project_id)
);

CREATE INDEX IF NOT EXISTS account_project_assignments_project_id_idx
  ON cscfeed.account_project_assignments (project_id);

INSERT INTO cscfeed.account_project_assignments (account_id, project_id)
SELECT account.id, account.project_id
  FROM cscfeed.accounts AS account
 WHERE account.project_id IS NOT NULL
   AND account.account_role IN ('employee', 'admin', 'project_manager')
ON CONFLICT (account_id, project_id) DO NOTHING;
