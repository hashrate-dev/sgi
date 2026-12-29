import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApp, go } from '../store.jsx';
import { query } from '../query.js';
import { fmtUsdt, fmtDate } from '../format.js';
import { Modal } from '../components/ui.jsx';
import { AddressLink, ChainStatus, MiniChain } from '../components/Explorer.jsx';
import { STATUS } from '../txinfo.js';
import { Modes, Amount, Concept, Recipient, recentPeople, percents } from '../components/MoneyForm.jsx';

const MEMO_MAX = 80;

export default function Send() {
  const { user, wallet, refreshWallet, notify, copy: copyTo } = useApp();
  const [mode, setMode] = useState('send'); // send | receive
  const [to, setTo] = useState(query().get('to') || '');
  const [rcpt, setRcpt] = useState(null);
  const [amount, setAmount] = useState(query().get('amount') || '');
  const [memo, setMemo] = useState('');
  const [round, setRound] = useState(0); // reinicia la nota al repetir o terminar
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const [txs, setTxs] = useState([]);
  const amountRef = useRef();

  useEffect(() => {
    const load = () => api.get('/transactions?limit=200').then((d) => setTxs(d.transactions.filter((t) => t.counterparty))).catch(() => {});
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [wallet?.balanceUsdt, done?.id]);

  const contacts = useMemo(() => recentPeople(txs), [txs]);
  const moves = useMemo(() => txs.filter((t) => t.network === 'INTERNAL'), [txs]);
  const month = useMemo(() => {
    const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
    let sent = 0, recv = 0;
    for (const t of moves) if (t.status !== 'failed' && new Date(t.createdAt) >= start) t.type === 'deposit' ? (recv += t.usdt) : (sent += t.usdt);
    return { sent, recv };
  }, [moves]);

  const bal = wallet?.balanceUsdt ?? 0;
  const amt = Number(amount) || 0;
  const over = wallet && amt > bal ? `No te alcanza: tenés ${fmtUsdt(bal)} USDT.` : '';
  const ready = rcpt && amt >= 0.01 && !over && !busy;

  const repeat = (t) => {
    setMode('send'); setTo(String(t.counterparty.uid)); setAmount(String(t.usdt)); setMemo(t.memo || ''); setRound((n) => n + 1);
    document.querySelector('.pay-main')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const copy = (t, label) => copyTo(t, label + ' copiado');
  const share = async () => {
    const text = `Enviame USDT por Hashpay a mi ID de cuenta ${user.uid} (o a ${user.email}). Sin comisión, en la red de prueba TRON Nile.`;
    if (navigator.share) { try { await navigator.share({ title: 'Hashpay', text }); } catch {} }
    else copy(text, 'Mensaje');
  };

  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/wallet/send', { to: to.trim(), amount, memo });
      setDone({ ...r, memo }); setConfirm(false); setAmount(''); setTo(''); setMemo(''); setRound((n) => n + 1);
      refreshWallet();
    } catch (e) { notify(e.message, true); setConfirm(false); }
    setBusy(false);
  };

  return (
    <>
      <div className="page-title">Enviar y recibir USDT</div>
      <div className="duo">
        <div className="card pay-main">
          <Modes value={mode} onChange={setMode} items={[['send', 'send', 'Enviar'], ['receive', 'inbox', 'Recibir']]} />
          {mode === 'send' ? (
            <form className="pay-form" onSubmit={(e) => { e.preventDefault(); if (ready) setConfirm(true); }}>
              <Recipient to={to} onTo={setTo} rcpt={rcpt} onRcpt={setRcpt} contacts={contacts} question="¿A quién le enviás?" onFound={() => amountRef.current?.focus()} />
              <Amount label="¿Cuánto?" value={amount} onChange={setAmount} quick={percents(bal)} inputRef={amountRef} />
              {over && <div className="error" role="alert">{over}</div>}
              <Concept key={round} name="nota" max={MEMO_MAX} placeholder="Ej.: alquiler, cena del viernes" hint="La van a ver vos y quien lo recibe" value={memo} onChange={setMemo} />
              <button className="btn btn-primary btn-block pay-cta" disabled={!ready}>
                {!rcpt ? 'Elegí a quién enviarle' : !(amt >= 0.01) ? 'Poné el monto' : `Enviar ${fmtUsdt(amt)} USDT a ${rcpt.name}`}
              </button>
              <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>Gratis en TRON Nile · No se puede revertir</div>
            </form>
          ) : (
            <div className="pay-form">
              <div className="muted" style={{ textAlign: 'center' }}>Pasale cualquiera de estos datos a quien te va a enviar.</div>
              <div className="id-box">
                <div><div className="muted" style={{ fontSize: 12 }}>Tu ID de cuenta</div><div className="num id-big">{String(user.uid).replace(/(\d{3})(?=\d)/g, '$1 ')}</div></div>
                <button className="btn btn-ghost btn-sm" onClick={() => copy(user.uid, 'ID')}>Copiar</button>
              </div>
              <div className="id-box">
                <div style={{ minWidth: 0 }}><div className="muted" style={{ fontSize: 12 }}>Tu email</div><div className="ellipsis" style={{ maxWidth: '100%' }}>{user.email}</div></div>
                <button className="btn btn-ghost btn-sm" onClick={() => copy(user.email, 'Email')}>Copiar</button>
              </div>
              <button className="btn btn-primary btn-block pay-cta" onClick={share}>Compartir mis datos</button>
              <div className="muted" style={{ fontSize: 13, textAlign: 'center' }}><AddressLink address={wallet?.wallets.find((w) => w.type === 'custodial')?.address}>Ver mi wallet en Tronscan ↗</AddressLink></div>
              <div className="muted" style={{ fontSize: 13, textAlign: 'center' }}>¿Querés saldo de prueba? <a href="#/wallet?tab=deposit">Pedí USDT de prueba</a></div>
            </div>
          )}
        </div>

        <div className="card pay-moves">
          <div className="row between"><h3 style={{ margin: 0 }}>Últimos envíos</h3><a href="#/history">Ver todo →</a></div>
          <div className="mini-stats">
            <div><span>Enviado este mes</span><b className="num">{fmtUsdt(month.sent)} USDT</b></div>
            <div><span>Recibido este mes</span><b className="num green">{fmtUsdt(month.recv)} USDT</b></div>
          </div>
          {!moves.length ? <div className="empty">Acá vas a ver lo que envíes y recibas.</div> : moves.slice(0, 6).map((t) => {
            const inb = t.type === 'deposit';
            return (
              <div key={t.id} className="mini-tx">
                <span className={'tx-ic ' + (inb ? 'in' : 'out')}>{inb ? '↙' : '↗'}</span>
                <div className="tx-main" style={{ flex: 1 }}><b>{inb ? 'De' : 'A'} {t.counterparty.name}</b><span className="muted">{t.memo ? t.memo + ' · ' : ''}{fmtDate(t.createdAt)}</span><MiniChain t={t} /></div>
                <div style={{ textAlign: 'right' }}>
                  <b className={'num ' + (inb ? 'green' : '')}>{inb ? '+' : '-'}{fmtUsdt(t.usdt)}</b>
                  {!inb && <div><button className="link-btn" style={{ fontSize: 12 }} aria-label={`Repetir el envío a ${t.counterparty.name}`} onClick={() => repeat(t)}>Repetir</button></div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {confirm && rcpt && (
        <Modal onClose={() => !busy && setConfirm(false)}>
          <div style={{ textAlign: 'center' }}>
            <div className="avatar lg" style={{ margin: '0 auto 10px' }}>{rcpt.name[0].toUpperCase()}</div>
            <div className="muted">Vas a enviar a {rcpt.name}</div>
            <div className="num" style={{ fontSize: 30, fontWeight: 800, margin: '4px 0 14px' }}>{fmtUsdt(amt)} USDT</div>
          </div>
          <div className="detail">
            <div className="kv"><span>Cuenta</span><span>{rcpt.email} · ID {rcpt.uid}</span></div>
            {memo && <div className="kv"><span>Nota</span><span>“{memo}”</span></div>}
            <div className="kv"><span>Red</span><span>TRON Nile (TRC20)</span></div>
            <div className="kv"><span>Comisión</span><span className="green">Gratis</span></div>
            <div className="kv"><span>Saldo después del envío</span><span className="num">{fmtUsdt(bal - amt)} USDT</span></div>
          </div>
          <div className="notice" style={{ margin: '14px 0' }}>Verificá el destinatario: el envío sale por TRON Nile y no se puede revertir.</div>
          <div className="row">
            <button className="btn btn-ghost" style={{ flex: 1 }} disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button>
            <button className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={send}>{busy ? 'Enviando…' : 'Confirmar envío'}</button>
          </div>
        </Modal>
      )}

      {done && (
        <Modal onClose={() => setDone(null)}>
          <div style={{ textAlign: 'center' }}>
            <div className="success-ring">✓</div>
            <h2 style={{ margin: '12px 0 4px' }}>{done.status === 'failed' ? STATUS.failed[1] : '¡Envío en camino!'}</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              Enviaste <b className="yellow num">{fmtUsdt(done.amount)} USDT</b> a {done.to.name} (ID {done.to.uid}).
              {done.memo && <><br />“{done.memo}”</>}
            </p>
            <ChainStatus id={done.id} status={done.status} txHash={done.txHash} />
            <div className="row">
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => { setDone(null); go('history'); }}>Ver en historial</button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => setDone(null)}>Hacer otro envío</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
