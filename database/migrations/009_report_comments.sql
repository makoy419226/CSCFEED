CREATE TABLE IF NOT EXISTS cscfeed.report_comments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id bigint NOT NULL REFERENCES cscfeed.reports(id) ON DELETE CASCADE,
  author_id bigint REFERENCES cscfeed.accounts(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  author_designation text NOT NULL DEFAULT '',
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS report_comments_report_created_idx
  ON cscfeed.report_comments (report_id, created_at, id);
