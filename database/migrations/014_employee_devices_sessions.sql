CREATE TABLE IF NOT EXISTS cscfeed.employee_devices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES cscfeed.accounts(id) ON DELETE CASCADE,
  device_label text,
  fingerprint_hash text NOT NULL,
  browser_name text NOT NULL,
  browser_version text NOT NULL DEFAULT '',
  os_name text NOT NULL,
  os_version text NOT NULL DEFAULT '',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, fingerprint_hash),
  CHECK (device_label IS NULL OR char_length(device_label) <= 80)
);

CREATE INDEX IF NOT EXISTS employee_devices_account_id_idx
  ON cscfeed.employee_devices (account_id);

ALTER TABLE cscfeed.auth_sessions
  ADD COLUMN IF NOT EXISTS id bigint GENERATED ALWAYS AS IDENTITY,
  ADD COLUMN IF NOT EXISTS device_id bigint REFERENCES cscfeed.employee_devices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS remember_me boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoke_reason text,
  ADD COLUMN IF NOT EXISTS revoked_by bigint REFERENCES cscfeed.accounts(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS auth_sessions_id_unique ON cscfeed.auth_sessions (id);
CREATE INDEX IF NOT EXISTS auth_sessions_device_id_idx ON cscfeed.auth_sessions (device_id);

CREATE TABLE IF NOT EXISTS cscfeed.employee_login_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint,
  device_id bigint,
  session_id bigint,
  event_type text NOT NULL CHECK (event_type IN (
    'login_success', 'login_failed', 'logout', 'session_renewal',
    'employee_session_revocation', 'employee_revoke_others',
    'admin_session_revocation', 'admin_revoke_all'
  )),
  ip_address text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_login_activity_created_at_idx
  ON cscfeed.employee_login_activity (created_at DESC);
CREATE INDEX IF NOT EXISTS employee_login_activity_account_created_idx
  ON cscfeed.employee_login_activity (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS employee_login_activity_device_created_idx
  ON cscfeed.employee_login_activity (device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS employee_login_activity_event_created_idx
  ON cscfeed.employee_login_activity (event_type, created_at DESC);

CREATE OR REPLACE FUNCTION cscfeed.prevent_login_activity_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('cscfeed.allow_login_activity_restore', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Login activity is append-only';
END;
$$;

DROP TRIGGER IF EXISTS employee_login_activity_immutable ON cscfeed.employee_login_activity;
CREATE TRIGGER employee_login_activity_immutable
  BEFORE UPDATE OR DELETE ON cscfeed.employee_login_activity
  FOR EACH ROW EXECUTE FUNCTION cscfeed.prevent_login_activity_mutation();
