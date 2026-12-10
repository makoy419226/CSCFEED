ALTER TABLE cscfeed.reports
  ADD COLUMN IF NOT EXISTS uploader_designation text;

UPDATE cscfeed.reports AS report
   SET uploader_designation = COALESCE(account.designation, '')
  FROM cscfeed.accounts AS account
 WHERE report.uploaded_by = account.id
   AND report.uploader_designation IS NULL;

UPDATE cscfeed.reports
   SET uploader_designation = ''
 WHERE uploader_designation IS NULL;

ALTER TABLE cscfeed.reports
  ALTER COLUMN uploader_designation SET DEFAULT '',
  ALTER COLUMN uploader_designation SET NOT NULL;

ALTER TABLE cscfeed.report_comments
  ADD COLUMN IF NOT EXISTS author_designation text;

UPDATE cscfeed.report_comments AS comment
   SET author_designation = COALESCE(account.designation, '')
  FROM cscfeed.accounts AS account
 WHERE comment.author_id = account.id
   AND comment.author_designation IS NULL;

UPDATE cscfeed.report_comments
   SET author_designation = ''
 WHERE author_designation IS NULL;

ALTER TABLE cscfeed.report_comments
  ALTER COLUMN author_designation SET DEFAULT '',
  ALTER COLUMN author_designation SET NOT NULL,
  DROP COLUMN IF EXISTS author_punch_id;
