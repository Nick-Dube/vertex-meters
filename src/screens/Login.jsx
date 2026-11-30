import { useState } from 'react';
import { Gauge, Loader2, ShieldCheck } from 'lucide-react';
import { useApp } from '../App.jsx';
import { signIn } from '../lib/auth.js';

export default function Login() {
  const { onSignedIn } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState(null); // challenge from Cognito
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const handle = async (p) => {
    setBusy(true); setErr(null);
    try {
      const r = await p;
      if (r.status === 'ok') return onSignedIn();
      setStep(r); setCode('');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="screen">
      <form className="login" onSubmit={(e) => { e.preventDefault(); if (!step) handle(signIn(email, password)); else handle(step.submit(code)); }}>
        <div className="logo"><Gauge size={32} color="#fff" /></div>
        <h1>Vertex Meters</h1>
        <p className="tag">Tap. Photograph. Done. Readings sync to Quality Hub - even from a basement with no signal.</p>

        {!step && (
          <>
            <label className="field"><span>Work email</span>
              <input className="input" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="field"><span>Quality Hub password</span>
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
          </>
        )}
        {step?.status === 'mfa' && (
          <label className="field"><span>{step.kind === 'totp' ? 'Code from your authenticator app' : `Code sent to ${step.destination || 'your phone'}`}</span>
            <input className="input tabular" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus required />
          </label>
        )}
        {step?.status === 'newPassword' && (
          <label className="field"><span>Choose a new password</span>
            <input className="input" type="password" autoComplete="new-password" value={code} onChange={(e) => setCode(e.target.value)} autoFocus required />
          </label>
        )}

        {err && <div className="banner bad" style={{ marginTop: 14 }}>{err}</div>}
        <button className="btn primary block" style={{ marginTop: 22 }} disabled={busy}>
          {busy ? <Loader2 className="spin" size={20} /> : step ? 'Continue' : 'Sign in'}
        </button>
        <p className="faint row" style={{ marginTop: 18, fontSize: 13, justifyContent: 'center' }}><ShieldCheck size={15} />Same account as Quality Hub</p>
      </form>
    </div>
  );
}
