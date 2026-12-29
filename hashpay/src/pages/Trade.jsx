import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, go } from '../store.jsx';
import { query } from '../query.js';
import { fmtUsd, fmtUsdt, fmtDate, BRAND_LABEL } from '../format.js';
import { Coin, Modal } from '../components/ui.jsx';
import { Modes, Amount, percents } from '../components/MoneyForm.jsx';
import PriceChart from '../components/PriceChart.jsx';
import { ChainStatus, MiniChain } from '../components/Explorer.jsx';

const BUY_PRESETS = [50, 100, 250, 500];

const short = (n) => (Math.floor(n * 100) / 100).toFixed(2); // para botones; el monto exacto va en “Recibís”

export default function Trade() {
  const { wallet, market, refreshWallet, notify } = useApp();
  const [side, setSide] = useState(query().get('side') === 'sell' ? 'sell' : 'buy');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState(null);
  const [qErr, setQErr] = useState('');
  const [quoting, setQuoting] = useState(false);
  const [cards, setCards] = useState(null);
  const [cardId, setCardId] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    api.get('/cards').then((d) => { const ok = d.cards.filter((c) => !c.expired); setCards(ok); if (ok[0]) setCardId(String(ok[0].id)); });
  }, []);
  useEffect(() => {
    const load = () => api.get('/transactions?limit=200').then((d) => setOrders(d.transactions.filter((t) => t.type === 'buy' || t.type === 'sell').slice(0, 8))).catch(() => {});
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [wallet?.balanceUsdt, done?.id]);

  // Cotización en vivo
  useEffect(() => {
    setQuote(null); setQErr('');
    if (!amount || Number(amount) <= 0) return;
    setQuoting(true);
    const t = setTimeout(() => {
      api.post('/quote', { side, amount }).then(setQuote).catch((e) => setQErr(e.message)).finally(() => setQuoting(false));
    }, 300);
    return () => { clearTimeout(t); setQuoting(false); };
  }, [amount, side]);

  const buy = side === 'buy';
  const bal = wallet?.balanceUsdt ?? 0;
  const lim = wallet?.limits;
  const feePct = ((buy ? wallet?.fees?.buyPct : wallet?.fees?.sellPct) ?? 0) * 100;
  const insufficient = !buy && Number(amount) > bal;
  const card = cards?.find((c) => String(c.id) === cardId);
  const up = (market?.change24h ?? 0) >= 0;

  const switchSide = (s) => { if (s !== side) { setSide(s); setAmount(''); } };
  const ready = quote && cardId && !insufficient;
  const cta = !(Number(amount) > 0) ? 'Poné el monto' : cards && !cards.length ? 'Agregá una tarjeta para seguir'
    : quote ? (buy ? `Comprar ${short(quote.usdt)} USDT` : `Vender ${short(quote.usdt)} USDT`) : quoting ? 'Calculando…' : buy ? 'Comprar USDT' : 'Vender USDT';

  const execute = async () => {
    setBusy(true);
    try {
      const r = await api.post('/' + side, { amount, cardId });
      setDone(r); setConfirm(false); setAmount('');
      refreshWallet();
    } catch (e) { notify(e.message, true); setConfirm(false); }
    setBusy(false);
  };

  return (
    <>
      <div className="page-title">Comprar y vender USDT</div>
      <div className="duo">
        <div className="card pay-main">
          <Modes value={side} onChange={switchSide} items={[['buy', 'plus', 'Comprar'], ['sell', 'minus', 'Vender']]} />
          <form className="pay-form" onSubmit={(e) => { e.preventDefault(); if (ready) setConfirm(true); }}>
            <Amount key={side} label={buy ? '¿Cuántos dólares querés gastar?' : `¿Cuántos USDT vendés? Tenés ${short(bal)}`} unit={buy ? 'USD' : 'USDT'} decimals={2}
              value={amount} onChange={setAmount} quick={buy ? BUY_PRESETS.map((n) => ['$' + n, n]) : percents(bal)}
              foot={buy ? `De ${lim?.minUsd ?? 10} a ${lim?.maxUsd ?? 10000} USD` : undefined} />

            <div className="get-box" aria-live="polite">
              <span className="muted">Recibís</span>
              <b className="num">{quote ? (buy ? fmtUsdt(quote.usdt) + ' USDT' : fmtUsd(quote.usd)) : quoting ? '…' : '—'}</b>
              <small className="muted num">{quote ? `Comisión ${feePct.toFixed(1)}% (${fmtUsd(quote.feeUsd)}) incluida · ` : `Comisión ${feePct.toFixed(1)}% · `}1 USDT = {(quote?.price ?? market?.price)?.toFixed(4) ?? '—'} USD</small>
            </div>
            {qErr && <div className="error" role="alert">{qErr}</div>}
            {insufficient && <div className="error" role="alert">No te alcanza: tenés {fmtUsdt(bal)} USDT.</div>}

            <div>
              <div className="row between pay-label"><span className="muted">{buy ? 'Pagás con' : 'Cobrás en'}</span><a href="#/cards?add=1">+ Agregar tarjeta</a></div>
              {cards?.length ? (
                <div className="card-pick">
                  {cards.map((c) => (
                    <button type="button" key={c.id} className={'card-opt' + (String(c.id) === cardId ? ' on' : '')} aria-pressed={String(c.id) === cardId} onClick={() => setCardId(String(c.id))}>
                      <span className={'mini-card ' + c.brand}>{c.brand === 'mastercard' ? '●●' : BRAND_LABEL[c.brand].slice(0, 4)}</span>
                      <span style={{ flex: 1, textAlign: 'left' }}><b>{BRAND_LABEL[c.brand]} •••• {c.last4}</b><small>Vence {String(c.expMonth).padStart(2, '0')}/{String(c.expYear).slice(-2)}</small></span>
                      <span className="radio" />
                    </button>
                  ))}
                </div>
              ) : cards && <div className="notice">Todavía no tenés tarjetas. <a href="#/cards?add=1">Agregá una</a> para continuar.</div>}
            </div>

            <button className={'btn btn-block pay-cta ' + (buy ? 'btn-green' : 'btn-red')} disabled={!ready}>{cta}</button>
            <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
              {buy ? 'Se acreditan en tu wallet de TRON Nile al confirmarse' : 'El banco lo acredita en 1 a 5 días hábiles'}
            </div>
          </form>
        </div>

        <div className="stack">
          <div className="card">
            <div className="row between">
              <div className="row" style={{ gap: 12 }}><div className="pair-ic"><Coin /><Coin usd /></div><div><b>USDT / USD</b><div className="muted" style={{ fontSize: 12 }}>Precio en vivo</div></div></div>
              <div style={{ textAlign: 'right' }}>
                <div className={'num ' + (up ? 'green' : 'red')} style={{ fontSize: 24, fontWeight: 800 }}>{market?.price?.toFixed(4) ?? '—'}</div>
                <div className={'num ' + (up ? 'green' : 'red')} style={{ fontSize: 12 }}>{up ? '▲ +' : '▼ '}{market?.change24h ?? 0}% 24h</div>
              </div>
            </div>
            <div style={{ marginTop: 12 }}><PriceChart data={market?.history} color={up ? '#0ECB81' : '#F6465D'} height={190} /></div>
          </div>
          <div className="card pay-moves">
            <div className="row between"><h3 style={{ margin: 0 }}>Tus últimas operaciones</h3><a href="#/history">Ver todo →</a></div>
            {!orders.length ? <div className="empty">Todavía no compraste ni vendiste USDT.</div> : orders.slice(0, 5).map((o) => {
              const inb = o.type === 'buy';
              return (
                <div key={o.id} className="mini-tx">
                  <span className={'tx-ic ' + (inb ? 'in' : 'out')}>{inb ? '+' : '−'}</span>
                  <div className="tx-main" style={{ flex: 1 }}><b>{inb ? 'Compra' : 'Venta'}</b><span className="muted">•••• {o.cardLast4} · {fmtDate(o.createdAt)}</span><MiniChain t={o} /></div>
                  <div style={{ textAlign: 'right' }}><b className={'num ' + (inb ? 'green' : '')}>{inb ? '+' : '-'}{fmtUsdt(o.usdt)} USDT</b><div className="muted num" style={{ fontSize: 12 }}>{fmtUsd(o.usd)}</div></div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {confirm && quote && (
        <Modal onClose={() => !busy && setConfirm(false)}>
          <h2 style={{ marginTop: 0 }}>Confirmar {buy ? 'compra' : 'venta'}</h2>
          <div className="confirm-swap">
            <div><span className="muted">{buy ? 'Pagás' : 'Vendés'}</span><b className="num">{buy ? fmtUsd(quote.usd) : `${fmtUsdt(quote.usdt)} USDT`}</b></div>
            <span className="muted" style={{ fontSize: 20 }}>→</span>
            <div style={{ textAlign: 'right' }}><span className="muted">Recibís</span><b className={'num ' + (buy ? 'green' : '')}>{buy ? `${fmtUsdt(quote.usdt)} USDT` : fmtUsd(quote.usd)}</b></div>
          </div>
          <div className="detail" style={{ marginTop: 14 }}>
            <div className="kv"><span>Precio</span><span className="num">{quote.price.toFixed(4)} USD</span></div>
            <div className="kv"><span>Comisión</span><span className="num">{fmtUsd(quote.feeUsd)}</span></div>
            <div className="kv"><span>Tarjeta</span><span>{card && `${BRAND_LABEL[card.brand]} •••• ${card.last4}`}</span></div>
            <div className="kv"><span>Red</span><span>TRON Nile (TRC20)</span></div>
          </div>
          <div className="notice" style={{ margin: '12px 0' }}>El precio final puede variar levemente al confirmar.</div>
          <div className="row">
            <button className="btn btn-ghost" style={{ flex: 1 }} disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button>
            <button className={'btn ' + (buy ? 'btn-green' : 'btn-red')} style={{ flex: 1 }} disabled={busy} onClick={execute}>{busy ? 'Procesando…' : 'Confirmar'}</button>
          </div>
        </Modal>
      )}

      {done && (
        <Modal onClose={() => setDone(null)}>
          <div style={{ textAlign: 'center' }}>
            <div className="success-ring">✓</div>
            <h2 style={{ margin: '12px 0 4px' }}>{done.side === 'buy' ? '¡Compra en camino!' : '¡Venta en camino!'}</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              {done.side === 'buy'
                ? <>Van <b className="yellow num">{fmtUsdt(done.usdt)} USDT</b> a tu wallet de Nile.</>
                : <>Se envían <b className="yellow num">{fmtUsd(done.usd)}</b> simulados a tu tarjeta.</>}
            </p>
            <ChainStatus id={done.id} status={done.status} txHash={done.txHash} />
            <div className="row">
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setDone(null)}>Seguir operando</button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => go('wallet')}>Ir a billetera</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
