import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { getDoctor, loginDoctor } from "../lib/doctorAuth";

// Doctor sign-in — mirrors the patient login flow. On success it persists the
// doctor (localStorage) and routes to the directory; the doctor pages redirect
// back here when no one is signed in.
export default function DoctorLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (getDoctor()) return <Navigate to="/doctor" replace />;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginDoctor(email, password)) {
      setError("Those credentials don't match our records.");
      return;
    }
    navigate("/doctor", { replace: true });
  };

  return (
    <div className="min-h-[100dvh] grid place-items-center px-4 py-8">
      <div className="w-full max-w-md">
        <header className="text-center mb-6">
          <img src="/interim-wordmark.png" alt="Interim" className="h-14 w-auto mx-auto mb-3" />
          <h1 className="text-xl font-semibold text-ink-900">Doctor sign in</h1>
          <p className="text-sm text-ink-500 mt-1">Access your patient dashboard.</p>
        </header>

        <form onSubmit={submit} className="card w-full min-w-0 overflow-hidden p-5 space-y-4">
          <label className="block min-w-0">
            <span className="text-[13px] font-medium text-ink-700">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@clinic.com"
              className="patient-auth-input"
            />
          </label>
          <label className="block min-w-0">
            <span className="text-[13px] font-medium text-ink-700">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
              className="patient-auth-input"
            />
          </label>

          {error && (
            <p className="text-[13px] text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!email.trim() || !password}
            className="w-full py-3 rounded-full bg-indigo-500 text-white text-sm font-medium hover:bg-indigo-600 disabled:opacity-40 transition-colors"
          >
            Sign in
          </button>
        </form>
        <p className="mt-4 text-center text-[12px] text-ink-400">
          Demo login: miller@interim.health · interim
        </p>
      </div>
    </div>
  );
}
