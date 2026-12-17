import React, { useEffect, useState } from "react";
import { AlertCircle, Laptop, RefreshCw, ShieldCheck } from "lucide-react";

const eventLabels = {
  login_success: "Successful login",
  login_failed: "Failed login",
  logout: "Logout",
  session_renewal: "Session renewal",
  employee_session_revocation: "Session revoked by employee",
  employee_revoke_others: "Other sessions signed out",
  admin_session_revocation: "Session revoked by administrator",
  admin_revoke_all: "All sessions revoked by administrator",
};

async function requestJson(url, options = {}) {
  const response = await fetch(url, { credentials: "include", ...options });
  const result = await response.json();
  if (!response.ok || result.success !== true) {
    throw new Error(result.message || "The request could not be completed.");
  }
  return result;
}

function formatTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function matchesSessionDate(session, filters) {
  const timestamp = new Date(session.createdAt).getTime();
  const from = filters.fromDate ? new Date(`${filters.fromDate}T00:00:00`).getTime() : Number.NEGATIVE_INFINITY;
  const to = filters.toDate ? new Date(`${filters.toDate}T23:59:59.999`).getTime() : Number.POSITIVE_INFINITY;
  return timestamp >= from && timestamp <= to;
}

export default function DevicesPage({
  isAdministrator,
  employees = [],
  initialEmployeeId = "",
  currentPunchId = "",
  onLogout,
  pageTitle = "",
}) {
  const [employeeId, setEmployeeId] = useState(initialEmployeeId);
  const [devices, setDevices] = useState([]);
  const [deviceSummary, setDeviceSummary] = useState(null);
  const [activity, setActivity] = useState([]);
  const [activityFilters, setActivityFilters] = useState({ eventType: "", fromDate: "", toDate: "" });
  const [activityOffset, setActivityOffset] = useState(0);
  const [activityTotal, setActivityTotal] = useState(0);
  const [deviceFilters, setDeviceFilters] = useState({ browser: "", os: "", status: "", fromDate: "", toDate: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [labels, setLabels] = useState({});

  const deviceUrl = isAdministrator
    ? `/api/auth/admin/devices?employeeId=${encodeURIComponent(employeeId)}`
    : "/api/auth/devices";
  const matchesSession = (session) =>
    (!deviceFilters.status || session.status === deviceFilters.status)
    && matchesSessionDate(session, deviceFilters);
  const hasSessionFilters = Boolean(deviceFilters.status || deviceFilters.fromDate || deviceFilters.toDate);
  const totalActiveSessionCount = devices.reduce(
    (count, device) => count + device.sessions.filter((session) => session.status === "active").length,
    0,
  );
  const filteredDevices = devices.filter((device) =>
    (!deviceFilters.browser || device.browserName.toLowerCase().includes(deviceFilters.browser.toLowerCase()))
    && (!deviceFilters.os || device.osName.toLowerCase().includes(deviceFilters.os.toLowerCase()))
    && (!hasSessionFilters || device.sessions.some(matchesSession)),
  );

  const loadDevices = async () => {
    if (isAdministrator && !employeeId) {
      setDevices([]);
      setDeviceSummary(null);
      return;
    }
    setIsLoadingDevices(true);
    setError("");
    try {
      const result = await requestJson(deviceUrl);
      setDevices(result.data);
      setLabels(Object.fromEntries(result.data.map((device) => [device.id, device.deviceLabel || ""])));
      if (isAdministrator) {
        const summary = await requestJson(`/api/auth/admin/summary?employeeId=${encodeURIComponent(employeeId)}`);
        setDeviceSummary(summary.data);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load devices and sessions.");
    } finally {
      setIsLoadingDevices(false);
    }
  };

  const loadActivity = async () => {
    if (!isAdministrator) return;
    setIsLoadingActivity(true);
    setError("");
    const query = new URLSearchParams({ limit: "25", offset: String(activityOffset) });
    if (employeeId) query.set("employeeId", employeeId);
    if (activityFilters.eventType) query.set("eventType", activityFilters.eventType);
    if (activityFilters.fromDate) query.set("fromDate", activityFilters.fromDate);
    if (activityFilters.toDate) query.set("toDate", activityFilters.toDate);
    try {
      const result = await requestJson(`/api/auth/admin/activity?${query}`);
      setActivity(result.data);
      setActivityTotal(result.pagination.total);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load login activity.");
    } finally {
      setIsLoadingActivity(false);
    }
  };

  useEffect(() => { void loadDevices(); }, [deviceUrl]);
  useEffect(() => { void loadActivity(); }, [isAdministrator, employeeId, activityFilters, activityOffset]);

  const saveLabel = async (deviceId) => {
    setIsSaving(true);
    setError("");
    try {
      await requestJson(`/api/auth/devices/${deviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: labels[deviceId]?.trim() || null }),
      });
      setNotice("Browser label saved.");
      await loadDevices();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save browser label.");
    } finally {
      setIsSaving(false);
    }
  };

  const revokeSession = async (session, device) => {
    const currentMessage = session.isCurrentSession
      ? " This is your current session; you will be signed out."
      : "";
    if (!window.confirm(`Revoke this session for ${device.deviceLabel || device.browserName}?${currentMessage}`)) return;
    setError("");
    try {
      const endpoint = isAdministrator
        ? `/api/auth/admin/employees/${encodeURIComponent(employeeId)}/sessions/${session.id}/revoke`
        : `/api/auth/sessions/${session.id}/revoke`;
      const result = await requestJson(endpoint, { method: "POST" });
      if (result.data?.isCurrentSession) {
        await onLogout();
        return;
      }
      setNotice("Session revoked.");
      await loadDevices();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Unable to revoke this session.");
    }
  };

  const revokeOthers = async () => {
    const warning = isAdministrator
      ? employeeId === currentPunchId
        ? " This is your own account, so this browser will be signed out."
        : " Your current administrator session will remain signed in."
      : " This browser will stay signed in.";
    if (!window.confirm(`Sign out sessions for the selected account?${warning}`)) return;
    setError("");
    try {
      const endpoint = isAdministrator
        ? `/api/auth/admin/employees/${encodeURIComponent(employeeId)}/sessions/revoke`
        : "/api/auth/sessions/revoke-others";
      const result = await requestJson(endpoint, { method: "POST" });
      if (result.data.isCurrentSession) {
        await onLogout();
        return;
      }
      setNotice(`${result.data.revokedCount} session${result.data.revokedCount === 1 ? "" : "s"} revoked.`);
      await loadDevices();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Unable to revoke sessions.");
    }
  };

  return (
    <div className="devices-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-dot" /> ACCOUNT SECURITY</div>
          <h1>{pageTitle || (isAdministrator ? "Devices & Login Activity" : "My Devices & Sessions")}</h1>
          <p>
            {isAdministrator
              ? "Review registered browsers, sessions, and the newest-first audit history."
              : "Review and revoke sessions associated with your browsers."}
          </p>
        </div>
      </section>

      {isAdministrator && <label className="devices-employee-filter">
        Employee
        <select value={employeeId} onChange={(event) => {
          setEmployeeId(event.target.value);
          setActivityOffset(0);
        }}>
          <option value="">All employees (activity only)</option>
          {employees.map((employee) => <option key={employee.punchId} value={employee.punchId}>
            {employee.name} · {employee.punchId}
          </option>)}
        </select>
      </label>}

      {error && <div className="login-error devices-error" role="alert"><AlertCircle size={17} />{error}</div>}
      {notice && <p className="devices-notice" role="status">{notice}</p>}
      {isAdministrator && deviceSummary && <p className="devices-summary" aria-live="polite">
        <strong>{deviceSummary.activeSessionCount}</strong> active sessions · <strong>{deviceSummary.failedLoginCount30Days}</strong> failed logins in the last 30 days
      </p>}

      <section className="report-section devices-section" aria-labelledby="devices-heading">
        <div className="section-heading">
          <div><h2 id="devices-heading">Registered browsers and sessions</h2><p>Browser details are user-agent estimates, not proof of a physical device.</p></div>
          <button type="button" className="button button-secondary" disabled={isLoadingDevices} onClick={() => void loadDevices()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        {isAdministrator && <div className="devices-activity-filters">
          <label>Browser<input value={deviceFilters.browser} onChange={(event) => setDeviceFilters((current) => ({ ...current, browser: event.target.value }))} placeholder="Search browser" /></label>
          <label>Operating system<input value={deviceFilters.os} onChange={(event) => setDeviceFilters((current) => ({ ...current, os: event.target.value }))} placeholder="Search OS" /></label>
          <label>Status<select value={deviceFilters.status} onChange={(event) => setDeviceFilters((current) => ({ ...current, status: event.target.value }))}>
            <option value="">All statuses</option><option value="active">Active</option><option value="expired">Expired</option><option value="revoked">Revoked</option>
          </select></label>
          <label>From<input type="date" value={deviceFilters.fromDate} onChange={(event) => setDeviceFilters((current) => ({ ...current, fromDate: event.target.value }))} /></label>
          <label>To<input type="date" value={deviceFilters.toDate} onChange={(event) => setDeviceFilters((current) => ({ ...current, toDate: event.target.value }))} /></label>
        </div>}
        {isAdministrator && !employeeId
          ? <p className="devices-empty">Select an employee to review their devices and sessions.</p>
          : isLoadingDevices
            ? <p className="devices-empty" role="status">Loading devices…</p>
            : filteredDevices.length === 0
              ? <p className="devices-empty">No registered browsers or sessions.</p>
              : filteredDevices.map((device) => <article className="device-card" key={device.id}>
                <header className="device-card-heading">
                  <Laptop size={18} />
                  <div><h3>{device.deviceLabel || device.browserName}</h3><p>{device.browserName} {device.browserVersion} · {device.osName} {device.osVersion}</p></div>
                  <span className="device-date">First seen {formatTime(device.firstSeenAt)}</span>
                </header>
                {!isAdministrator && device.id !== "legacy" && <form className="device-label-form" onSubmit={(event) => {
                  event.preventDefault();
                  void saveLabel(device.id);
                }}>
                  <label>Browser label
                    <input maxLength={80} value={labels[device.id] || ""} onChange={(event) => setLabels((current) => ({ ...current, [device.id]: event.target.value }))} placeholder="e.g. Office desktop" />
                  </label>
                  <button className="button button-secondary" type="submit" disabled={isSaving}>Save label</button>
                </form>}
                <div className="table-wrap">
                  <table className="devices-table">
                    <thead><tr><th>Last activity</th><th>Expires</th><th>Remember me</th><th>Status</th><th>Actions</th></tr></thead>
                    <tbody>{device.sessions.filter(matchesSession).map((session) => <tr key={session.id}>
                      <td>{formatTime(session.lastSeenAt)}</td>
                      <td>{formatTime(session.expiresAt)}</td>
                      <td>{session.rememberMe ? "Yes" : "No"}</td>
                      <td><span className={`device-status device-status-${session.status}`}>{session.isCurrentSession ? "Active · this browser" : session.status}</span></td>
                      <td>{session.status === "active" && <button className="text-button" type="button" onClick={() => void revokeSession(session, device)}>Revoke</button>}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </article>)}
        {(isAdministrator ? deviceSummary?.activeSessionCount > 0 : totalActiveSessionCount > 1) && (
          <button type="button" className="button button-danger devices-revoke-others" onClick={() => void revokeOthers()}>
            <ShieldCheck size={15} />{isAdministrator ? "Revoke all sessions" : "Sign out other devices"}
          </button>
        )}
      </section>

      {isAdministrator && <section className="report-section devices-section" aria-labelledby="activity-heading">
        <div className="section-heading">
          <div><h2 id="activity-heading">Login activity audit</h2><p>Audit history, not real-time monitoring.</p></div>
        </div>
        <div className="devices-activity-filters">
          <label>Event
            <select value={activityFilters.eventType} onChange={(event) => {
              setActivityFilters((current) => ({ ...current, eventType: event.target.value }));
              setActivityOffset(0);
            }}>
              <option value="">All events</option>
              {Object.entries(eventLabels).map(([event, label]) => <option key={event} value={event}>{label}</option>)}
            </select>
          </label>
          <label>From<input type="date" value={activityFilters.fromDate} onChange={(event) => {
            setActivityFilters((current) => ({ ...current, fromDate: event.target.value }));
            setActivityOffset(0);
          }} /></label>
          <label>To<input type="date" value={activityFilters.toDate} onChange={(event) => {
            setActivityFilters((current) => ({ ...current, toDate: event.target.value }));
            setActivityOffset(0);
          }} /></label>
        </div>
        {isLoadingActivity
          ? <p className="devices-empty" role="status">Loading activity…</p>
          : activity.length === 0
            ? <p className="devices-empty">No activity matches these filters.</p>
            : <div className="table-wrap"><table className="devices-table">
              <thead><tr><th>Time</th><th>Employee</th><th>Event</th><th>IP address</th><th>Details</th></tr></thead>
              <tbody>{activity.map((event) => <tr key={event.id}>
                <td>{formatTime(event.createdAt)}</td>
                <td>{event.employeeName || "Unknown"}{event.employeePunchId ? ` · ${event.employeePunchId}` : ""}</td>
                <td>{eventLabels[event.eventType] || event.eventType}</td>
                <td>{event.ipAddress || "—"}</td>
                <td>{event.metadata?.rememberMe === true
                  ? "Remember me"
                  : event.metadata?.rememberMe === false
                    ? "Standard session"
                    : event.metadata?.actorId
                      ? `Administrator account ${event.metadata.actorId}`
                      : event.metadata?.revokedCount !== undefined
                        ? `${event.metadata.revokedCount} sessions`
                        : "—"}</td>
              </tr>)}</tbody>
            </table></div>}
        <div className="devices-pagination">
          <span>{activityTotal} event{activityTotal === 1 ? "" : "s"}</span>
          <button className="button button-secondary" type="button" disabled={activityOffset === 0 || isLoadingActivity} onClick={() => setActivityOffset((value) => Math.max(0, value - 25))}>Previous</button>
          <button className="button button-secondary" type="button" disabled={activityOffset + 25 >= activityTotal || isLoadingActivity} onClick={() => setActivityOffset((value) => value + 25)}>Next</button>
        </div>
      </section>}
    </div>
  );
}
