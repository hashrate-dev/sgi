import { useEffect, useRef, useState } from 'react';
import { useApp, go } from '../store.jsx';
import { fmtUsdt, fmtUsd } from '../format.js';
import { Logo } from './ui.jsx';
import Icon from './icons.jsx';

const LINKS = [
  ['dashboard', 'Inicio', 'home'],
  ['trade', 'Comprar / Vender', 'trade'],
  ['pay', 'Pagar', 'scan'],
  ['send', 'Enviar', 'send'],
  ['wallet', 'Billetera', 'wallet'],
  ['history', 'Historial', 'history'],
  ['cards', 'Tarjetas', 'card'],
];
// En el celular entran 5: el resto está en el menú de usuario
const MOBILE = ['dashboard', 'send', 'pay', 'wallet', 'history'].map((r) => LINKS.find((l) => l[0] === r));
const HIDE_KEY = 'hp_hide_balance';

function UserMenu({ user, onLogout, copy }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const nav = (r) => { setOpen(false); go(r); };
  const copyId = () => copy(user.uid, 'ID copiado');

  return (
    <div className="umenu" ref={ref}>
      <button className={'umenu-btn' + (open ? ' open' : '')} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <span className="avatar">{user.name[0].toUpperCase()}</span>
        <span className="umenu-id hide-sm">
          <b>{user.name.split(' ')[0]}</b>
          <small className="num">ID {user.uid}</small>
        </span>
        <Icon name="chevron" size={16} className="umenu-chev" />
      </button>
      {open && (
        <div className="umenu-pop" role="menu">
          <div className="umenu-head">
            <span className="avatar lg">{user.name[0].toUpperCase()}</span>
            <div style={{ minWidth: 0 }}>
              <b>{user.name}</b>
              <div className="muted ellipsis" style={{ fontSize: 12, maxWidth: 200 }}>{user.email}</div>
              <button className="umenu-uid num" onClick={copyId}>ID {user.uid} <Icon name="copy" size={12} /></button>
            </div>
          </div>
          <div className="umenu-tag"><Icon name="shield" size={14} /> Cuenta protegida · Red de prueba</div>
          <button className="umenu-item only-sm" role="menuitem" onClick={() => nav('trade')}><Icon name="trade" />Comprar / Vender</button>
          {[['wallet', 'Billetera', 'wallet'], ['cards', 'Tarjetas', 'card'], ['history', 'Historial', 'history'], ['send', 'Enviar USDT', 'send']].map(([r, t, i]) => (
            <button key={r} className="umenu-item" role="menuitem" onClick={() => nav(r)}><Icon name={i} />{t}</button>
          ))}
          <div className="umenu-sep" />
          <button className="umenu-item danger" role="menuitem" onClick={onLogout}><Icon name="logout" />Cerrar sesión</button>
        </div>
      )}
    </div>
  );
}

export default function Layout({ route, children }) {
  const { user, market, wallet, online, outdated, logout, copy } = useApp();
  const up = (market?.change24h ?? 0) >= 0;
  const [hide, setHide] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  const toggleHide = (e) => { e.stopPropagation(); localStorage.setItem(HIDE_KEY, hide ? '0' : '1'); setHide(!hide); };
  const bal = wallet?.balanceUsdt ?? 0;

  return (
    <>
      {outdated && <button className="update-bar" onClick={() => window.location.reload()}>Hay una versión nueva de Hashpay. Tocá para actualizar</button>}
      {!online && <div className="offline" role="alert">Sin conexión con el servidor. Reintentando…</div>}
      {wallet?.network?.testnet && (
        <div className="demo-banner">RED DE PRUEBA · {wallet.network.name} · USDT de prueba sin valor real · Pagos con tarjeta simulados · <a href={wallet.network.explorerAddress + wallet.wallets[0]?.address} target="_blank" rel="noreferrer">Mi wallet en Tronscan ↗</a></div>
      )}
      <header className="header">
        <a href="#/dashboard" aria-label="Inicio"><Logo /></a>
        <nav className="nav">
          {LINKS.map(([r, t, i]) => (
            <a key={r} href={'#/' + r} className={route === r ? 'active' : ''}>
              <Icon name={i} />{t}
            </a>
          ))}
        </nav>
        <div className="header-right">
          <div className="balance-pill" onClick={() => go('wallet')} title="Ir a Billetera">
            <span className="bp-ic"><Icon name="wallet" size={16} /></span>
            <div>
              <div className="muted" style={{ fontSize: 11 }}>Saldo total</div>
              <div className="num" style={{ fontWeight: 700 }}>
                {wallet ? (hide ? '******' : fmtUsdt(Math.floor(bal * 100) / 100)) : '—'} <span style={{ fontSize: 11, fontWeight: 600 }}>USDT</span>
                <span className="muted hide-sm" style={{ fontSize: 11, fontWeight: 400, marginLeft: 6 }}>≈ {hide ? '****' : fmtUsd(bal * (market?.price ?? 1))}</span>
              </div>
            </div>
            <button className="icon-btn" onClick={toggleHide} title={hide ? 'Mostrar saldo' : 'Ocultar saldo'} aria-label={hide ? 'Mostrar saldo' : 'Ocultar saldo'}>
              <Icon name={hide ? 'eyeOff' : 'eye'} size={16} />
            </button>
          </div>
          <button className="btn btn-primary btn-sm hide-sm buy-cta" onClick={() => go('trade')}><Icon name="plus" size={16} />Comprar USDT</button>
          <UserMenu user={user} onLogout={logout} copy={copy} />
        </div>
      </header>
      <div className="ticker">
        <span><b>USDT/USD</b></span>
        <span className={'num ' + (up ? 'green' : 'red')}><b>{market?.price?.toFixed(4) ?? '—'}</b></span>
        <span className="muted">24h <span className={'num ' + (up ? 'green' : 'red')}>{up ? '+' : ''}{market?.change24h ?? 0}%</span></span>
        <span className="muted">Máx 24h <span className="num" style={{ color: 'var(--text)' }}>{market?.high24h ?? '—'}</span></span>
        <span className="muted">Mín 24h <span className="num" style={{ color: 'var(--text)' }}>{market?.low24h ?? '—'}</span></span>
        <span className="muted">Red <span style={{ color: 'var(--text)' }}>{wallet?.network?.name ?? 'TRON'} (TRC20)</span></span>
      </div>
      <main className="container">{children}</main>
      <nav className="mobile-nav">
        {MOBILE.map(([r, t, i]) => (
          <a key={r} href={'#/' + r} className={(route === r ? 'active' : '') + (r === 'pay' ? ' nav-pay' : '')}>
            <Icon name={i} size={20} />{t}
          </a>
        ))}
      </nav>
    </>
  );
}
