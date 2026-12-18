ALTER TABLE cscfeed.report_comment_notifications
  ADD COLUMN IF NOT EXISTS actor_name text,
  ADD COLUMN IF NOT EXISTS reaction text;

ALTER TABLE cscfeed.report_comment_notifications
  DROP CONSTRAINT IF EXISTS report_comment_notifications_notification_type_check;

ALTER TABLE cscfeed.report_comment_notifications
  ADD CONSTRAINT report_comment_notifications_notification_type_check
  CHECK (notification_type IN ('comment', 'report', 'reaction'));

DROP INDEX IF EXISTS cscfeed.report_comment_notifications_account_comment_unique;

CREATE UNIQUE INDEX IF NOT EXISTS report_comment_notifications_account_comment_type_unique
  ON cscfeed.report_comment_notifications (account_id, comment_id, notification_type)
  WHERE comment_id IS NOT NULL;
