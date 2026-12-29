import { useEffect, useState } from 'react';
import { api } from '../api.js';
import VirtualCardBox from '../components/VirtualCardBox.jsx';
import { useAssets } from '../useAssets.js';
import { useApp, go } from '../store.jsx';
import { Coin } from '../components/ui.jsx';
import { WalletHero } from '../components/WalletOverview.jsx';
import PriceChart from '../components/PriceChart.jsx';
import TxRow from '../components/TxRow.jsx';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
};

export default function Dashboard() {
  const { user, wallet, market, notify, copy, refreshWallet } = useApp();
  const [txs, setTxs] = useState(null);
  const [assets] = useAssets();
  const [cards, setCards] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = () => api.get('/transactions?limit=200').then((d) => setTxs(d.transactions)).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [wallet?.balanceUsdt, wallet?.pending]);
  useEffect(() => { api.get('/cards').then((d) => setCards(d.cards)).catch(() => {}); }, []);

  const up = (market?.change24h ?? 0) >= 0;
  const onAction = (k) => go(
    k === 'pay' ? 'pay' : k === 'deposit' ? 'wallet?tab=deposit' : k === 'withdraw' ? 'wallet?tab=withdraw' : k === 'send' ? 'send' : k === 'sell' ? 'trade?side=sell' : 'trade'
  );
  const demoDeposit = async () => {
    setBusy(true);
    try { const r = await api.post('/wallet/deposit-demo', {}); await refreshWallet(); notify(`${r.amount} USDT de prueba en camino por Nile`); } catch (e) { notify(e.message, true); refreshWallet(); }
    setBusy(false);
  };

  // Primeros pasos (se calculan con datos reales de la cuenta)
  const steps = [
    { done: cards?.length > 0, t: 'Agregá una tarjeta', d: 'Para comprar y vender USDT', to: 'cards?add=1' },
    { done: txs?.some((t) => t.type === 'buy'), t: 'Comprá tus primeros USDT', d: 'Con tu tarjeta de prueba', to: 'trade' },
    { done: txs?.some((t) => t.network === 'INTERNAL' && t.type === 'withdraw'), t: 'Enviá USDT a alguien', d: 'Gratis, con su email o ID', to: 'send' },
    { done: wallet?.wallets?.some((w) => w.type === 'external'), t: 'Vinculá tu wallet', d: 'TronLink u otra wallet TRC20', to: 'wallet' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const copyId = () => copy(user.uid, 'ID copiado');

  return (
    <>
      <div style={{ marginBottom: 20 }}>
        <div className="page-title" style={{ margin: 0 }}>{greeting()}, {user.name.split(' ')[0]} 👋</div>
        <div className="muted row" style={{ gap: 8 }}>
          <span>ID de cuenta <span className="num" style={{ color: 'var(--text)' }}>{user.uid}</span></span>
          <button className="link-btn" style={{ fontSize: 13 }} onClick={copyId}>Copiar</button>
        </div>
      </div>

      <div className="duo dash">
        <div className="stack">
          <WalletHero assets={assets} demo={wallet?.demo} busy={busy} onDemo={demoDeposit} onAction={onAction} actions={['pay', 'send', 'buy', 'sell', 'deposit']} />
          <div className="card dash-moves">
            <div className="row between" style={{ marginBottom: 4 }}><h3 style={{ margin: 0 }}>Actividad reciente</h3><a href="#/history">Ver todo →</a></div>
            {!txs ? <div className="empty">Cargando…</div> : !txs.length ? (
              <div className="empty-cards" style={{ marginTop: 12 }}>
                <div style={{ fontSize: 36 }}>🚀</div>
                <b>Todavía no hay movimientos</b>
                <div className="muted" style={{ fontSize: 13 }}>Comprá tus primeros USDT o pedí que te envíen.</div>
              </div>
            ) : txs.slice(0, 7).map((t) => <TxRow key={t.id} t={t} onClick={() => go('history?id=' + t.id)} />)}
          </div>
        </div>
        <div className="stack">
          <VirtualCardBox />
          {cards && txs && doneCount < steps.length && (
            <div className="card">
              <div className="row between"><h3 style={{ margin: 0 }}>Primeros pasos</h3><span className="muted num">{doneCount}/{steps.length}</span></div>
              <div className="progress"><div style={{ width: (doneCount / steps.length) * 100 + '%' }} /></div>
              {steps.filter((s) => !s.done).map((s) => (
                <button key={s.t} className="step-item" onClick={() => go(s.to)}>
                  <span className="step-check" />
                  <span style={{ flex: 1, textAlign: 'left' }}><b>{s.t}</b><small>{s.d}</small></span>
                  <span className="tx-chev">›</span>
                </button>
              ))}
            </div>
          )}
          <div className="card">
            <div className="row between">
              <div className="row" style={{ gap: 12 }}><div className="pair-ic"><Coin /><Coin usd /></div><div><b>USDT / USD</b><div className="muted" style={{ fontSize: 12 }}>Precio en vivo</div></div></div>
              <div style={{ textAlign: 'right' }}>
                <div className={'num ' + (up ? 'green' : 'red')} style={{ fontSize: 22, fontWeight: 800 }}>{market?.price?.toFixed(4) ?? '—'}</div>
                <div className={'num ' + (up ? 'green' : 'red')} style={{ fontSize: 12 }}>{up ? '▲ +' : '▼ '}{market?.change24h ?? 0}% 24h</div>
              </div>
            </div>
            <div style={{ marginTop: 12 }}><PriceChart data={market?.history} color={up ? '#0ECB81' : '#F6465D'} height={150} /></div>
          </div>
        </div>
      </div>
    </>
  );
}
