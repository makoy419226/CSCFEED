ALTER TABLE cscfeed.report_comment_notifications
  ALTER COLUMN comment_id DROP NOT NULL;

ALTER TABLE cscfeed.report_comment_notifications
  ADD COLUMN IF NOT EXISTS notification_type text NOT NULL DEFAULT 'comment'
  CHECK (notification_type IN ('comment', 'report'));

ALTER TABLE cscfeed.report_comment_notifications
  DROP CONSTRAINT IF EXISTS report_comment_notifications_account_id_comment_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS report_comment_notifications_account_comment_unique
  ON cscfeed.report_comment_notifications (account_id, comment_id)
  WHERE comment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS report_comment_notifications_account_report_unique
  ON cscfeed.report_comment_notifications (account_id, report_id)
  WHERE notification_type = 'report';
