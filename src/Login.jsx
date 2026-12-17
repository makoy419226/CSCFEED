import React, { useEffect, useState } from "react";
import { CircleAlert, Eye, EyeOff, KeyRound, LoaderCircle, LogIn, UserRound } from "lucide-react";

function isJsonResponse(response) {
  return (response.headers.get("content-type") || "").toLowerCase().includes("application/json");
}

export default function Login({ onLogin, serviceMessage = "" }) {
  const [isIntroPlaying, setIsIntroPlaying] = useState(() =>
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [isIntroFadingOut, setIsIntroFadingOut] = useState(false);
  const [mode, setMode] = useState("employee");
  const [employeeId, setEmployeeId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(serviceMessage);

  useEffect(() => {
    if (!isIntroPlaying || isIntroFadingOut) return undefined;
    const timeout = window.setTimeout(() => setIsIntroFadingOut(true), 10000);
    return () => window.clearTimeout(timeout);
  }, [isIntroPlaying, isIntroFadingOut]);

  useEffect(() => {
    if (!isIntroFadingOut) return undefined;
    const timeout = window.setTimeout(() => setIsIntroPlaying(false), 200);
    return () => window.clearTimeout(timeout);
  }, [isIntroFadingOut]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(
          mode === "employee"
            ? { employeeId, rememberMe, ...(password ? { password } : {}) }
            : { username, password },
        ),
      });

      if (!isJsonResponse(response)) {
        throw new Error("The sign-in API returned a non-JSON response. Check /api/health and verify the Vite API proxy is connected.");
      }

      const result = await response.json();
      if (!response.ok || !result || result.success !== true) {
        setError(typeof result?.message === "string"
          ? result.message
          : typeof result?.error === "string"
            ? result.error
            : "Sign-in failed. Check your details and try again.");
        return;
      }

      const account = result.user;
      if (!account || typeof account.name !== "string" || typeof account.role !== "string") {
        throw new Error("The authentication service returned an invalid account.");
      }

      const role = account.role.toLowerCase();
      if ((mode === "administrator" && role !== "super_admin") || (mode === "employee" && role === "super_admin")) {
        setError(mode === "administrator"
          ? "This account does not have administrator access."
          : "Use administrator sign-in for this account.");
        return;
      }

      onLogin({
        name: account.name || account.username,
        role,
        punchId: account.punchId || account.username || employeeId,
        projectId: account.projectId || null,
        projectIds: account.projectIds || [],
        projectManagerProjectIds: account.projectManagerProjectIds || [],
      });
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "Unable to complete sign-in. Reports remain locked.");
    } finally {
      setIsLoading(false);
    }
  };

  const isEmployee = mode === "employee";

  if (isIntroPlaying) {
    return (
      <main className={`login-intro ${isIntroFadingOut ? "login-intro-exit" : ""}`} aria-label="CSC Feed introduction">
        <video className="login-intro-backdrop" autoPlay muted playsInline loop preload="auto" aria-hidden="true" tabIndex={-1}>
          <source src="/logo-animation.mp4" type="video/mp4" />
        </video>
        <video
          className="login-intro-video"
          autoPlay
          muted
          playsInline
          preload="auto"
          aria-label="Concord Stars Contracting logo animation"
          onEnded={() => setIsIntroFadingOut(true)}
          onError={() => setIsIntroFadingOut(true)}
        >
          <source src="/logo-animation.mp4" type="video/mp4" />
        </video>
        <button className="login-intro-skip" type="button" onClick={() => setIsIntroFadingOut(true)}>
          Skip introduction
        </button>
      </main>
    );
  }

  return (
    <main className="login-shell">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand-panel">
          <img className="login-logo" src="/concord-header-mark.png" alt="Concord logo" />
          <p className="login-company">CONCORD STARS CONTRACTING L.L.C.</p>
          <p className="login-product">PROJECT REPORTS</p>
          <div className="login-heading">
            <h1 id="login-title">{isEmployee ? "Welcome back" : "Administrator sign-in"}</h1>
            <p>{isEmployee ? "Sign in with your employee Punch ID." : "Use your administrator account to continue."}</p>
          </div>
        </div>

        <div className="login-form-panel">
          <h2 className="login-signin-title">Sign in</h2>
          <form className="login-form" onSubmit={handleSubmit}>
          {isEmployee ? (
            <>
            <label className="login-label" htmlFor="login-employee-id">
              Employee / Punch ID
              <span className="login-input-wrap">
                <UserRound className="login-field-icon" size={17} aria-hidden="true" />
                <input
                  autoFocus
                  id="login-employee-id"
                  type="text"
                  inputMode="numeric"
                  autoComplete="username"
                  maxLength={10}
                  placeholder="Enter your employee ID"
                  value={employeeId}
                  onChange={(event) => {
                    setEmployeeId(event.target.value.replace(/\D/g, ""));
                    setError("");
                  }}
                  required
                />
              </span>
              <small>Only active employee accounts can sign in.</small>
            </label>
            <label className="login-label" htmlFor="login-employee-password">
              Password <span className="optional">(if you have set one)</span>
              <span className="login-input-wrap">
                <KeyRound className="login-field-icon" size={17} aria-hidden="true" />
                <input
                  id="login-employee-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Leave blank if you have not set one"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setError("");
                  }}
                />
                <button
                  className="login-password-toggle"
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((visible) => !visible)}
                >
                  {showPassword ? <EyeOff className="login-eye-icon" size={17} /> : <Eye className="login-eye-icon" size={17} />}
                </button>
              </span>
              <small>Appointed Admin accounts continue to use Punch ID only.</small>
            </label>
            <label className="login-remember-me">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(event) => setRememberMe(event.target.checked)}
              />
              <span>Remember me</span>
              <small>Keep this browser signed in for the configured remembered-session period.</small>
            </label>
            </>
          ) : (
            <>
              <label className="login-label" htmlFor="login-admin-username">
                Administrator username
                <span className="login-input-wrap">
                  <UserRound className="login-field-icon" size={17} aria-hidden="true" />
                  <input
                    autoFocus
                    id="login-admin-username"
                    type="text"
                    autoComplete="username"
                    placeholder="Enter username"
                    value={username}
                    onChange={(event) => {
                      setUsername(event.target.value);
                      setError("");
                    }}
                    required
                  />
                </span>
              </label>
              <label className="login-label" htmlFor="login-admin-password">
                Password
                <span className="login-input-wrap">
                  <KeyRound className="login-field-icon" size={17} aria-hidden="true" />
                  <input
                    id="login-admin-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError("");
                    }}
                    required
                  />
                  <button
                    className="login-password-toggle"
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff className="login-eye-icon" size={17} /> : <Eye className="login-eye-icon" size={17} />}
                  </button>
                </span>
              </label>
            </>
          )}

          {error && (
            <div className="login-error" role="alert">
              <CircleAlert className="login-error-icon" size={17} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button className="button button-primary login-submit" type="submit" disabled={isLoading || (isEmployee ? !employeeId.trim() : !username.trim() || !password)}>
            {isLoading ? <LoaderCircle size={17} className="login-spinner" /> : <LogIn size={17} className="login-action-icon" />}
            Sign in
          </button>
          </form>

          <button
            className="login-mode-toggle"
            type="button"
            onClick={() => {
              setMode(isEmployee ? "administrator" : "employee");
              setPassword("");
              setError("");
            }}
          >
            {isEmployee ? "Administrator sign-in" : "Employee sign-in"}
          </button>
          <p className="login-footnote">Your reports stay private until the server confirms your account.</p>
        </div>
      </section>
    </main>
  );
}
