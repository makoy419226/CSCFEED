CREATE TABLE IF NOT EXISTS cscfeed.report_comment_reactions (
  comment_id bigint NOT NULL REFERENCES cscfeed.report_comments(id) ON DELETE CASCADE,
  account_id bigint NOT NULL REFERENCES cscfeed.accounts(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('👍', '❤️', '😂', '😮', '😢', '👏')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, account_id, reaction)
);
