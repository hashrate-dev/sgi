import { useState } from 'react';
import { fmtUsd, fmtUsdt } from '../format.js';
import { Coin } from './ui.jsx';
import Icon from './icons.jsx';
import { useApp } from '../store.jsx';
import { AddressLink } from './Explorer.jsx';

// Paleta categórica (modo oscuro), orden fijo: el color sigue al activo, nunca a su ranking
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];
const HIDE_KEY = 'hp_hide_balance';

const ACTIONS = {
  deposit: ['inbox', 'Depositar'], withdraw: ['outbox', 'Retirar'], send: ['send', 'Enviar'], pay: ['scan', 'Pagar'], buy: ['plus', 'Comprar'], sell: ['minus', 'Vender'],
};

// Pedido diario de USDT de prueba
export function ClaimButton({ busy, onClaim, className }) {
  const { wallet } = useApp();
  const amount = wallet?.limits?.dailyClaim ?? 1000;
  const next = wallet?.nextClaimAt > Date.now() ? new Date(wallet.nextClaimAt) : null;
  const label = next ? `Próximo pedido: ${next.toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
    : busy ? 'Enviando a Nile…' : `+ Pedir ${amount} USDT de prueba`;
  return <button className={'btn btn-ghost ' + className} disabled={busy || !!next} onClick={onClaim} title={`${amount} USDT de prueba una vez cada 24 horas`}>{label}</button>;
}

// `actions`: accesos a mostrar; el primero es el destacado
export function WalletHero({ assets, demo, busy, onDemo, onAction, actions = ['deposit', 'withdraw', 'send', 'buy', 'sell'] }) {
  const [hide, setHide] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  const toggle = () => { localStorage.setItem(HIDE_KEY, hide ? '0' : '1'); setHide(!hide); };
  const m = (s) => (hide ? '••••••' : s);
  const usdt = assets?.assets.find((a) => a.symbol === 'USDT');
  const mine = useApp().wallet?.wallets.find((w) => w.type === 'custodial');
  return (
    <div className="wallet-hero hero-v2">
      <div className="wallet-hero-main">
        <div className="row" style={{ gap: 8 }}>
          <span className="muted">Valor total estimado</span>
          <button className="link-btn muted" onClick={toggle} aria-label={hide ? 'Mostrar saldo' : 'Ocultar saldo'}><Icon name={hide ? 'eyeOff' : 'eye'} /></button>
        </div>
        <div className="hero-value num">{assets ? m(fmtUsd(assets.totalUsd)) : '—'}</div>
        <div className="muted num">≈ {usdt ? m(fmtUsdt(usdt.total)) : '—'} USDT</div>
        <div className="hero-stats">
          <div><span>Disponible</span><b className="num">{usdt ? m(fmtUsdt(usdt.available)) : '—'} USDT</b></div>
          {usdt?.inProcess > 0 && <div><span>En proceso</span><b className="num">{m(fmtUsdt(usdt.inProcess))} USDT</b></div>}
          <div><span>Red</span><b>TRON Nile · TRC20</b></div>
          {mine && <div><span>Tu wallet</span><b><AddressLink address={mine.address}>Ver en Tronscan ↗</AddressLink></b></div>}
        </div>
      </div>
      <div className="wallet-actions">
        {actions.map((k, i) => (
          <button key={k} className={'action-btn' + (i === 0 ? ' primary' : '')} onClick={() => onAction(k)}>
            <span className="action-ic"><Icon name={ACTIONS[k][0]} size={20} /></span>{ACTIONS[k][1]}
          </button>
        ))}
        {demo && <ClaimButton className="btn-sm demo-btn" busy={busy} onClaim={onDemo} />}
      </div>
    </div>
  );
}

export function AssetsCard({ assets, error }) {
  const [hideZero, setHideZero] = useState(false);
  const [q, setQ] = useState('');
  if (!assets) return <div className="card"><div className="empty">{error ? 'No se pudieron cargar los activos. Reintentando…' : 'Cargando activos…'}</div></div>;
  // Buscar y ocultar solo ayudan cuando hay muchas monedas
  const many = assets.assets.length > 5;
  const rows = assets.assets
    .filter((a) => !hideZero || a.total > 0)
    .filter((a) => !q || (a.symbol + a.name).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="card">
      <div className="row between"><h3 style={{ margin: 0 }}>Mis activos</h3><b className="num">{fmtUsd(assets.totalUsd)}</b></div>
      {many && (
        <div className="row wrap" style={{ marginTop: 12 }}>
          <input className="input input-sm" style={{ flex: 1 }} placeholder="Buscar moneda" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="check"><input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> Ocultar saldos en 0</label>
        </div>
      )}
      {!rows.length && <div className="empty">No hay monedas para mostrar</div>}
      {rows.map((a) => (
        <div key={a.symbol} className="asset">
          <Coin />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row between"><b>{a.symbol} <span className="net-tag">{a.network}</span></b><b className="num">{fmtUsdt(a.total)}</b></div>
            <div className="row between muted" style={{ fontSize: 12 }}><span>{a.name}</span><span className="num">{fmtUsd(a.usd)}</span></div>
            <div className="pct-cell"><div className="pct-track"><div className="pct-fill" style={{ width: a.pct + '%', background: SERIES[a.slot % SERIES.length] }} /></div><span className="num">{a.pct.toFixed(1)}%</span></div>
            {a.inProcess > 0 && <div className="muted num" style={{ fontSize: 12 }}>Disponible {fmtUsdt(a.available)} · En proceso {fmtUsdt(a.inProcess)}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}
