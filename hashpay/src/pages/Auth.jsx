import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { Logo } from '../components/ui.jsx';

export default function Auth() {
  const { setUser } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const d = await api.post(mode === 'login' ? '/auth/login' : '/auth/register', form);
      setUser(d.user);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="auth-wrap">
      <section className="auth-hero">
        <Logo size={36} />
        <h1>Entrá y salí del mundo cripto <em>en minutos</em></h1>
        <p className="muted" style={{ fontSize: 17, maxWidth: 460 }}>
          Convertí USD de tu tarjeta en USDT sobre la red TRON, o retirá tus USDT de vuelta a tu tarjeta.
        </p>
        <div className="auth-feats">
          <div className="auth-feat"><i>⇄</i>USD ⇄ USDT con tarjeta de crédito o débito</div>
          <div className="auth-feat"><i>◈</i>Wallet TRC20 propia + conectá TronLink</div>
          <div className="auth-feat"><i>⚡</i>Comisiones bajas en red TRON</div>
        </div>
      </section>
      <section className="auth-panel">
        <form className="auth-card stack" onSubmit={submit}>
          <div className="only-sm auth-logo"><Logo size={36} /></div>
          <div className="notice">DEMO · Red de prueba TRON Nile con USDT sin valor real y tarjetas simuladas. No uses una contraseña ni una tarjeta real.</div>
          <h2>{mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</h2>
          {mode === 'register' && (
            <label className="field"><span>Nombre completo</span>
              <input className="input" value={form.name} onChange={set('name')} autoComplete="name" required />
            </label>
          )}
          <label className="field"><span>Email</span>
            <input className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
          </label>
          <label className="field"><span>Contraseña</span>
            <div className="input-group" style={{ padding: '0 0 0 14px' }}>
              <input style={{ fontSize: 14, fontWeight: 400, padding: '12px 0' }} type={showPw ? 'text' : 'password'} value={form.password}
                onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
              <button type="button" className="link-btn" style={{ padding: '0 14px', color: 'var(--muted)' }} onClick={() => setShowPw(!showPw)}>
                {showPw ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </label>
          {mode === 'register' && <div className="muted" style={{ fontSize: 12 }}>Mínimo 8 caracteres, con letras y números.</div>}
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Procesando…' : mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
          </button>
          <div className="muted" style={{ textAlign: 'center' }}>
            {mode === 'login' ? '¿No tenés cuenta? ' : '¿Ya tenés cuenta? '}
            <button type="button" className="link-btn" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
              {mode === 'login' ? 'Registrate' : 'Iniciá sesión'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
