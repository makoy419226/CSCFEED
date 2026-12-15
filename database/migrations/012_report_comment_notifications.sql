CREATE TABLE IF NOT EXISTS cscfeed.report_comment_notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES cscfeed.accounts(id) ON DELETE CASCADE,
  report_id bigint NOT NULL REFERENCES cscfeed.reports(id) ON DELETE CASCADE,
  comment_id bigint NOT NULL REFERENCES cscfeed.report_comments(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (account_id, comment_id)
);

CREATE INDEX IF NOT EXISTS report_comment_notifications_account_created_idx
  ON cscfeed.report_comment_notifications (account_id, created_at DESC, id DESC);
