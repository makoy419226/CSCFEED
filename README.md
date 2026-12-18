# CSC Feed — Project Reports

A responsive frontend skeleton for sharing reports across multiple projects. The interface follows the reference app's compact sidebar, blue-accented controls, cards, and accessible form patterns.

## Run locally

```sh
npm install
```

**Quick start on Windows:** run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-local.ps1`. If PostgreSQL is not installed it runs the first-time setup below. In VS Code, opening the project also starts `npm run dev` in a terminal; remote VS Code workspaces auto-forward port `5173`.

**Quick start on macOS:** install Node.js/npm and PostgreSQL, make sure PostgreSQL is running, then run `./scripts/start-local.sh` (or `sh scripts/start-local.sh`). No PowerShell installation is needed.

Both launchers run `npm run start:local` ([scripts/start-local.js](scripts/start-local.js)), which prepares the database and migrations, creates or checks the Super User (failing early with the real error), starts the API and web app, waits until the API reports ready, and prints the sign-in details. The macOS launcher does not install PostgreSQL; on first run, the startup flow will ask for the PostgreSQL administrator password in the terminal.

On a new Windows PC, run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup-local.ps1` (or `npm run setup` once Node.js is installed). It installs Node.js LTS and PostgreSQL 17 on port 5432 with winget if they are missing (asking for a new `postgres` superuser password and elevating only for the install), sets the PostgreSQL service to start automatically, adds `psql` to your user PATH, runs `npm install`, and then launches the app as described below. Pass `-SetupOnly` to stop before launching.

Each PC has its own local database, so accounts, reports, and a changed Super User password do not carry over between PCs. If the Super User cannot sign in, run `npm run admin:doctor` to check the database, migrations, and admin account; `npm run admin:doctor -- --reset` sets a new Super User password (12–72 characters) and signs out existing admin sessions.

After installing PostgreSQL and Node.js, run `npm run dev` in an interactive terminal. It checks the API and web ports, starts PostgreSQL if needed, applies the migrations, and starts the app. On first run, it asks for the PostgreSQL administrator password without echo, creates the local `cscfeed` database and dedicated owner/app roles with generated passwords, and saves their connection URLs in the Git-ignored `.env`. The administrator password is not saved. Existing databases are not recreated; recovery of existing dedicated role passwords requires explicit confirmation.

In VS Code, forward port `5173` to open the app; Vite proxies API requests to port `5001`. Forward port `5001` separately only when you need direct access to the API.

If service permissions prevent PostgreSQL from starting, start it from Windows Services and rerun `npm run dev`. The startup checks that API and web ports are free and does not terminate a process that already owns either port. `npm run dev:local` is an alias for `npm run dev`; `npm run dev:stack` runs the API and web processes directly without preflight or database migrations. When using `dev:stack`, run `npm run db:prepare:local` to apply migrations without starting or stopping the app.

To configure an existing database manually, copy `.env.example` to `.env` and set valid `DATABASE_URL` and `MIGRATION_DATABASE_URL` values before running `npm run dev:local`.
If either saved local role password is rejected, `npm run dev:local` offers an interactive recovery using a PostgreSQL administrator login. Confirming it rotates only the `cscfeed_owner` and `cscfeed_app` passwords for the local `cscfeed` database and updates `.env`; it does not modify database contents. Remote databases and other role names must be corrected manually. Existing databases are not recreated; incomplete existing setups are left untouched and must be corrected manually.

## Prototype scope

- Browse and filter reports by project, date, or search terms.
- Add projects with a name, description, and color, then edit those details later.
- Delete projects only when no reports reference them.
- Administer manpower accounts by Punch ID, employee name, designation, role, and active status.
- Unassigned employees can view all active projects and submit reports to any of them. Assigned employees can view projects, submit reports, and comment on reports shared with all their assigned projects; previously submitted reports remain in their personal report history after a transfer.
- Admins can assign employees to multiple projects or transfer an employee from the Manpower directory. Project Manager assignments can be edited together, allowing a manager to manage multiple projects. Transfers are recorded in the Manpower page's project transfer log.
- The Super User can grant Admin access to employees and Project Managers. Admins can manage reports, projects, and manpower accounts, but only the Super User can grant or revoke Admin access, edit Super User settings, or alter the Super User account. Revoking Admin access restores the employee's prior Employee or Project Manager role.
- Admin access remains separate from Project Manager appointments. Appointed admins can view all reports, manage projects and manpower accounts, and archive reports; they cannot grant or revoke Admin access or change the Super User account.
- The Super User can appoint active employees as Project Managers and assign them to multiple projects (one manager per project). Project Managers can view, upload, download, edit, archive, and export reports only in their assigned projects; they cannot manage accounts or projects.
- Admins can permanently delete selected reports with their evidence files and delete employee or appointed-admin accounts. A deleted user's reports and uploader attribution are retained. The Super User account is protected from deletion.
- Open each employee's dated report log from the manpower directory to review report details and attachments.
- Add a report with a project, date, signed-in user, title, description, and multiple file attachments, with a confirmation before upload.
- Preview attached images, PDFs, DOCX/CSV text, and XLSX/CSV tables in the browser; older DOC/XLS files can be downloaded.
- Download a report package as a ZIP containing an A4 portrait PDF summary with a table for report ID, project name, title, description, and report date, plus all evidence attachments in an `evidence/` folder; individual attachments can also be downloaded separately.
- Report logs default to today's reports across projects; the inclusive start and end date filters can be changed or cleared. Project/all-project ZIP exports use the selected dates and group reports into project folders with each report folder named by its report date; Project Managers are restricted to their assigned projects.
- Store and stream uploaded files from server-local storage.
- Let the Super User download a complete database-and-files backup or restore a compatible archive after password confirmation.
- View project cards and report counts.
- Let employees remember a browser for a configurable period, review and revoke their own sessions, and label browser profiles. Admins can inspect employee sessions and a paginated login activity audit from the Manpower directory.

## Application architecture

```text
Express API
  ├─ Authentication identity and route access checks
  ├─ Zod input validation
  ├─ Domain routes and report workflow transitions
  └─ Drizzle ORM queries and transactions
       ├─ Local PostgreSQL application data
       ├─ PC-local filesystem storage for large technical uploads
       └─ Optional email notifications when SMTP is configured
```

The API is split into route, identity/authorization, validation, domain, storage, and notification modules under `server/`. All projects, manpower changes, admin accounts, credentials, and report metadata are persisted in PostgreSQL. Uploaded files are streamed to `UPLOAD_DIR` (default `storage/reports`, excluded from Git); each file is limited to 512 MiB by default and can be changed with `MAX_UPLOAD_BYTES`. Reports have no file-count or combined-size cap. The Super User can download one JSON backup containing application database records and Base64-encoded stored report files, or restore a compatible JSON backup. Restore replaces current records and files, requires the current Super Admin password, and revokes all sessions. The default maximum JSON backup size is 5 GiB and can be changed with `MAX_BACKUP_BYTES`. Backups do not include server secrets or environment configuration; keep `PASSWORD_ENCRYPTION_KEY` and other required deployment settings safe separately. Backups contain sensitive account and credential information; protect them and keep copies off the application server. Reports become available to administrators immediately after upload. Appointed admins and the Super User can archive active reports; only the Super User can permanently delete selected reports and their evidence files. Deleting a manpower account revokes its sessions while keeping its reports and uploader snapshots.

Email is disabled unless SMTP settings and `REPORT_NOTIFICATION_EMAILS` are provided. If an email fails after an upload commits, the report remains saved and the API returns a notification warning.
Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, and comma-separated `REPORT_NOTIFICATION_EMAILS` in `.env` to enable upload notifications.

The employee/admin login screens use a local Express API backed by PostgreSQL and Drizzle ORM. Vite proxies `/api/*` to that API on `127.0.0.1:5001`; set `CSCFEED_API_URL` if it runs elsewhere. The API issues opaque, database-backed, HttpOnly session cookies and fails closed if the database or migrations are unavailable.

Employee sign-in includes an unchecked Remember me option. Normal sessions keep the existing 8-hour lifetime; remembered sessions default to 30 days and can be configured with `REMEMBER_ME_DAYS` (1–3650). Device entries group logins by a one-way hash of the browser user-agent and show parsed browser/OS estimates; this is not physical-device identification. Employees can manage sessions in **My Devices & Sessions**. Admins can open **Devices & Sessions** from a Manpower row or review the newest-first audit under **Login Activity**. Admin access follows the app's existing global Admin/Super User roles; no department-scoping model exists. Login activity contains minimal metadata and is append-only through the application.

Copy `.env.example` to `.env` and set `DATABASE_URL` to the least-privilege runtime connection. The app uses PostgreSQL through this connection (the default local setup stores it in the local `cscfeed` database); a hosted PostgreSQL service such as Supabase is only involved if `DATABASE_URL` is explicitly configured to point there. Uploaded file contents are stored on the API server's filesystem under `UPLOAD_DIR`, not in Supabase Storage. For restore, the runtime database role also needs `UPDATE` permission on the `cscfeed` identity sequences; the local setup applies this grant automatically. Set `MIGRATION_DATABASE_URL` to a schema-owner connection for migration commands. In development, the API creates the initial Super User (`admin`, reserved Punch ID `0000`) with password `admin123` if it does not already exist. Set `BOOTSTRAP_ADMIN_PASSWORD` to override that initial password. This development default is weak and must never be used in production. Production requires `BOOTSTRAP_ADMIN_PASSWORD` with at least 12 characters and applies that configured password to the Super User at startup. Existing reserved admin accounts are upgraded to the protected Super User role at startup.

Employee and Project Manager sign-in accepts a Punch ID and, when set, a password. Appointed Admins can browse and export all active reports, transfer employee project assignments, appoint and assign Project Managers, and create projects. They cannot change or delete accounts, passwords, existing projects, or reports. Only the Super User can grant or revoke Admin access, manage account settings, and change account details. The Super User account is protected from manpower edits and role changes. Employees can be assigned to multiple projects by an administrator and submit reports, comment, or browse/download reports across all of their assigned projects. Projects with reports cannot be deleted.

The Super User and appointed Admins can view set passwords for manpower accounts, including appointed Admin accounts, from the Manpower directory. Only the Super User can set, reset, or clear those passwords. Passwords remain bcrypt-hashed for sign-in and are also encrypted with AES-256-GCM for viewing. Configure `PASSWORD_ENCRYPTION_KEY` as a private 64-character hexadecimal key, keep it stable and backed up, and use the same key on every server connected to that database. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Run the database migrations after updating. Existing hashes cannot be reversed; the Super User must reset an existing password before it can be viewed. The Super User account itself is excluded from the Manpower directory.

## PostgreSQL data layer

Apply the database schema with `psql`. Manpower accounts are device/database-specific; add them through the app after setup rather than seeding a local roster:

```powershell
$env:MIGRATION_DATABASE_URL = "postgres://..."
psql "$env:MIGRATION_DATABASE_URL" --single-transaction -v ON_ERROR_STOP=1 -f .\database\migrations\001_core.sql -f .\database\migrations\002_admin_roles.sql -f .\database\migrations\003_account_and_report_deletion.sql -f .\database\migrations\004_project_managers.sql -f .\database\migrations\005_project_manager_appointments.sql -f .\database\migrations\006_manpower_transfer_log.sql -f .\database\migrations\007_delegated_admin_access.sql -f .\database\migrations\008_recoverable_password_view.sql -f .\database\migrations\009_report_comments.sql -f .\database\migrations\010_reporter_designations.sql -f .\database\migrations\011_employee_project_assignments.sql -f .\database\migrations\012_report_comment_notifications.sql -f .\database\migrations\013_report_upload_notifications.sql
```

Apply the Drizzle-managed authentication tables after the core schema:

```powershell
npm run db:migrate
npm run db:studio
npm run dev
```

The local startup workflow applies `014_employee_devices_sessions.sql` after Drizzle creates the authentication tables. If applying migrations manually, run `npm run db:migrate` first, then run `psql "$env:MIGRATION_DATABASE_URL" --single-transaction -v ON_ERROR_STOP=1 -f .\database\migrations\014_employee_devices_sessions.sql`.

`npm run db:studio` opens Drizzle Studio on `127.0.0.1:4983` and uses `MIGRATION_DATABASE_URL` or `DATABASE_URL` from `.env`. The Drizzle auth schema is in `src/db/auth-schema.js`; the full ORM table definitions are in `src/db/schema.js`. Configuration is in `drizzle.config.js`, and generated migrations are stored in `database/drizzle`. Run migrations with the schema-owner URL. After changing a Drizzle-managed table, generate and review a migration with `npm run db:generate`, then apply it with `npm run db:migrate`.

Run the migration as a dedicated non-superuser database owner. The management functions are `SECURITY DEFINER`; do not make a superuser their owner.

The core migration creates account, project, report, and report-attachment tables; Punch IDs are stored as text so leading zeroes are preserved. The admin-role migration adds the protected Super User role, makes role assignment Super User-only, and protects that account from appointed-admin changes. The account/report deletion migration snapshots report uploader attribution and allows account references to be cleared while retaining report history. The Project Manager migrations add Super User appointments, allow a Project Manager to manage multiple projects, and clear assignments when a manager becomes inactive or loses the appointment. Employee project assignments are stored separately and backfilled from existing single-project assignments; employee visibility and report access apply to every assigned project. Existing assigned employees are migrated to Project Manager accounts. The report-comments and reporter-designation migrations store each author's name and designation without exposing Punch IDs in report attribution. The local `npm run dev` startup applies these custom migrations in sequence after restart. The migrations also define account upsert/activation/role/external-identity functions, project create/update/list functions, report create/list/archive/file-metadata functions, and timestamp triggers. Client-facing functions run with the migration owner’s privileges and a fixed search path; direct table and function access is revoked from `PUBLIC`.

After applying the migration, grant only the backend role access to the schema and functions. For example, run as a database administrator and replace the role name if needed:

```sql
CREATE ROLE cscfeed_app LOGIN;
GRANT USAGE ON SCHEMA cscfeed TO cscfeed_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA cscfeed TO cscfeed_app;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON cscfeed.accounts, cscfeed.auth_credentials, cscfeed.auth_sessions,
     cscfeed.employee_devices, cscfeed.employee_login_activity,
     cscfeed.projects, cscfeed.reports, cscfeed.report_files
  TO cscfeed_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA cscfeed TO cscfeed_app;
```

The API must set `cscfeed.actor_punch_id` transaction-locally before calling the legacy account-aware PL/pgSQL functions. Never let a browser set that database context directly or expose database credentials to the client. The API bootstraps the initial admin account on first startup; employees are added through the app. Report rows store the first attachment for compatibility; all files are indexed in `cscfeed.report_files`, and their bytes are kept under the configured local `UPLOAD_DIR`.
