import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api.js';
import { useAssets } from '../useAssets.js';
import { useApp, go } from '../store.jsx';
import { WalletHero, AssetsCard, ClaimButton } from '../components/WalletOverview.jsx';
import { query } from '../query.js';
import { fmtUsdt, shortAddr } from '../format.js';
import { Modal } from '../components/ui.jsx';
import { AddressLink, ChainStatus } from '../components/Explorer.jsx';
import { Modes, Amount, percents } from '../components/MoneyForm.jsx';

const TRON_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

export default function Wallet() {
  const { wallet, refreshWallet, notify, copy: copyTo } = useApp();
  const [tab, setTab] = useState(query().get('tab') === 'withdraw' ? 'withdraw' : 'deposit');
  const [qr, setQr] = useState('');
  const [wd, setWd] = useState({ address: '', amount: '' });
  const [confirmWd, setConfirmWd] = useState(false);
  const [link, setLink] = useState({ address: '', label: '' });
  const [adding, setAdding] = useState(false); // formulario para vincular una wallet
  const [busy, setBusy] = useState(false);
  const [dest, setDest] = useState(null); // { internal, name, email, self }
  const [last, setLast] = useState(null); // última operación enviada a Nile
  const [assets, assetsError] = useAssets();
  const [gas, setGas] = useState(null);
  useEffect(() => { api.get('/wallet/network').then(setGas).catch(() => {}); }, [wallet?.pending]);
  const panel = useRef();
  const openTab = (t) => { setTab(t); panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const onAction = (k) => {
    if (k === 'deposit' || k === 'withdraw') openTab(k);
    else go(k === 'send' || k === 'pay' ? k : k === 'sell' ? 'trade?side=sell' : 'trade');
  };
  useEffect(() => {
    setDest(null);
    if (!TRON_RE.test(wd.address)) return;
    api.get('/wallet/lookup?address=' + wd.address).then(setDest).catch(() => {});
  }, [wd.address]);

  const custodial = wallet?.wallets.find((w) => w.type === 'custodial');
  const externals = wallet?.wallets.filter((w) => w.type === 'external') ?? [];
  const bal = wallet?.balanceUsdt ?? 0;
  const internal = dest?.internal && !dest.self;
  const fee = internal ? 0 : wallet?.fees?.withdrawUsdt ?? 0;

  useEffect(() => {
    if (custodial) QRCode.toDataURL(custodial.address, { margin: 0, width: 320 }).then(setQr);
  }, [custodial?.address]);

  const copy = (t) => copyTo(t, 'Dirección copiada');

  const run = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify(e.message, true); }
    setBusy(false);
  };

  const demoDeposit = () => run(async () => {
    const r = await api.post('/wallet/deposit-demo', {}).catch((e) => { refreshWallet(); throw e; });
    setLast({ ...r, title: `Depósito de prueba: ${r.amount} USDT` });
    await refreshWallet();
  });

  const withdraw = () => run(async () => {
    const r = await api.post('/wallet/withdraw', wd);
    setLast({ ...r, title: `${internal ? `Envío a ${dest.name}` : 'Retiro'}: ${fmtUsdt(Number(wd.amount))} USDT` });
    setConfirmWd(false); setWd({ address: '', amount: '' });
    await refreshWallet();
  });

  const linkWallet = (address, label) => run(async () => {
    await api.post('/wallet/link', { address, label });
    setLink({ address: '', label: '' }); setAdding(false);
    await refreshWallet();
    notify('Wallet vinculada');
  });

  const connectTronLink = async () => {
    const tl = window.tronLink;
    if (!tl) return notify('No se detectó TronLink. En el celular, abrí Hashpay desde el navegador de la app TronLink, o pegá tu dirección abajo.', true);
    try {
      await tl.request({ method: 'tron_requestAccounts' });
      const addr = window.tronWeb?.defaultAddress?.base58;
      if (!addr) throw new Error('TronLink bloqueado: desbloquealo e intentá de nuevo');
      linkWallet(addr, 'TronLink');
    } catch (e) { notify(e.message || 'Conexión cancelada', true); }
  };

  const unlink = (id) => run(async () => { await api.del('/wallet/' + id); await refreshWallet(); });

  const amt = Number(wd.amount) || 0;
  const wdError = wd.address && !TRON_RE.test(wd.address) ? 'Dirección TRC20 inválida'
    : dest?.self ? 'Esa es tu propia dirección de depósito'
    : amt + fee > bal && amt > 0 ? 'Saldo insuficiente' : '';

  const ready = TRON_RE.test(wd.address) && amt > 0 && !wdError && !busy;
  const min = wallet?.limits?.minWithdraw ?? 5;
  return (
    <>
      <div className="page-title">Billetera</div>
      <WalletHero assets={assets} demo={wallet?.demo} busy={busy} onDemo={demoDeposit} onAction={onAction} actions={['send', 'pay', 'buy', 'sell']} />

      {last && <div className="card" style={{ marginTop: 16 }}><div className="row between"><b>{last.title}</b><button className="link-btn" onClick={() => setLast(null)}>Ocultar</button></div><ChainStatus key={last.id} id={last.id} status={last.status} txHash={last.txHash} /></div>}

      <div className="duo" style={{ marginTop: 16, scrollMarginTop: 90 }} ref={panel}>
        <div className="card pay-main">
          <Modes value={tab} onChange={setTab} items={[['deposit', 'inbox', 'Depositar'], ['withdraw', 'outbox', 'Retirar']]} />
          {tab === 'deposit' && custodial && (
            <div className="pay-form">
              <div className="dep-qr">
                {qr && <img className="qr" src={qr} alt="QR de tu dirección de depósito" />}
                <div className="muted" style={{ fontSize: 13 }}>Tu dirección de depósito · TRON Nile (TRC20)</div>
                <div className="addr">{custodial.address}</div>
              </div>
              <button className="btn btn-primary btn-block pay-cta" onClick={() => copy(custodial.address)}>Copiar dirección</button>
              <div className="notice">Mandá solo <b>USDT de prueba por TRON Nile (TRC20)</b>. No envíes fondos reales.</div>
              <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
                Se acredita solo en ~1 minuto ({wallet.network.confirmations} confirmaciones) · <AddressLink address={custodial.address}>Ver en Tronscan ↗</AddressLink>
              </div>
              <ClaimButton className="btn-block" busy={busy} onClaim={demoDeposit} />
              <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>Podés pedir {wallet.limits?.dailyClaim ?? 1000} USDT de prueba una vez cada 24 horas.</div>
              <details className="more"><summary>¿Preferís usar el faucet de Nile?</summary>
                <div className="muted">Pedí USDT o TRX gratis en el <a href={wallet.network.faucet} target="_blank" rel="noreferrer">faucet de Nile ↗</a> y mandalos a esta dirección. Contrato USDT: <AddressLink address={wallet.network.contract}>{shortAddr(wallet.network.contract)} ↗</AddressLink>.</div>
              </details>
            </div>
          )}

          {tab === 'withdraw' && (
            <form className="pay-form" onSubmit={(e) => { e.preventDefault(); if (ready) setConfirmWd(true); }}>
              {externals.length > 0 && (
                <div>
                  <div className="muted pay-label">Tus wallets</div>
                  <div className="contacts">
                    {externals.map((w) => (
                      <button type="button" key={w.id} className="contact" onClick={() => setWd({ ...wd, address: w.address })}><span className="avatar">{w.label[0].toUpperCase()}</span><span><b>{w.label}</b><small className="num">{shortAddr(w.address)}</small></span></button>
                    ))}
                  </div>
                </div>
              )}
              <label className="field"><span>¿A qué dirección TRC20?</span>
                <input className="input" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} placeholder="Empieza con T…" value={wd.address} onChange={(e) => setWd({ ...wd, address: e.target.value.trim() })} />
              </label>
              {internal && <div className="notice ok">✓ Es una cuenta Hashpay: <b>{dest.name}</b> ({dest.email}). Se envía por Nile sin comisión.</div>}
              <Amount label="¿Cuánto?" value={wd.amount} onChange={(amount) => setWd((p) => ({ ...p, amount }))} quick={percents(Math.max(0, bal - fee))} foot={`Mínimo ${min} USDT · Tenés ${fmtUsdt(bal)}`} />
              {amt > 0 && (
                <div className="send-summary" style={{ margin: 0 }}>
                  <div className="kv"><span>Comisión</span><span className="green">Gratis</span></div>
                  <div className="kv total"><span>Se descuenta de tu saldo</span><b className="num">{fmtUsdt(amt + fee)} USDT</b></div>
                </div>
              )}
              {wdError && <div className="error" role="alert">{wdError}</div>}
              <button className="btn btn-primary btn-block pay-cta" disabled={!ready}>
                {!wd.address ? 'Poné la dirección' : !amt ? 'Poné el monto' : `Retirar ${fmtUsdt(amt)} USDT`}
              </button>
              <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>¿Es para otro usuario Hashpay? <a href="#/send">Envialo gratis</a></div>
            </form>
          )}
        </div>

        <div className="stack">
          <AssetsCard assets={assets} error={assetsError} />
          <div className="card">
            <div className="row between"><h3 style={{ margin: 0 }}>Mis wallets</h3><button className="link-btn" onClick={() => setAdding(!adding)} aria-expanded={adding}>{adding ? 'Cancelar' : '+ Vincular'}</button></div>
            {custodial && (
              <div className="mini-tx">
                <div className="tx-main" style={{ flex: 1 }}><b>{custodial.label}</b><span className="muted num">{shortAddr(custodial.address)}</span><span><AddressLink address={custodial.address}>Ver en Tronscan ↗</AddressLink></span></div>
                <button className="btn btn-ghost btn-sm" onClick={() => copy(custodial.address)}>Copiar</button>
              </div>
            )}
            {externals.map((w) => (
              <div key={w.id} className="mini-tx">
                <div className="tx-main" style={{ flex: 1 }}><b>{w.label}</b><span className="muted num">Externa · {shortAddr(w.address)}</span><span><AddressLink address={w.address}>Ver en Tronscan ↗</AddressLink></span></div>
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => unlink(w.id)}>Quitar</button>
              </div>
            ))}
            {gas && custodial && (
              <div className="notice" style={{ margin: '12px 0' }}>
                <b>TRX para comisiones:</b> <span className="num">{gas.wallet?.trx ?? '—'}</span> en tu wallet · <span className="num">{gas.hot?.trx ?? '—'}</span> en la tesorería.
                {(gas.wallet?.trx ?? 0) < 5 && (gas.hot?.trx ?? 0) < 8 && <> Para enviar necesitás TRX de Nile: pedilos gratis en el <a href={wallet.network.faucet} target="_blank" rel="noreferrer">faucet de Nile ↗</a> con tu dirección.</>}
              </div>
            )}
            {wallet?.treasury && (
              <div className="mini-tx">
                <div className="tx-main" style={{ flex: 1 }}><b>Tesorería de prueba Hashpay</b><span className="muted num">{shortAddr(wallet.treasury)}</span><span><AddressLink address={wallet.treasury}>Ver en Tronscan ↗</AddressLink></span></div>
                <button className="btn btn-ghost btn-sm" onClick={() => copy(wallet.treasury)}>Copiar</button>
              </div>
            )}
            {adding && (
              <form className="stack" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); linkWallet(link.address, link.label || 'Mi wallet'); }}>
                <button type="button" className="btn btn-block" onClick={connectTronLink}>Conectar TronLink</button>
                <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>o pegá la dirección</div>
                <input className="input" aria-label="Dirección TRC20" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} placeholder="Dirección TRC20 (T...)" value={link.address} onChange={(e) => setLink({ ...link, address: e.target.value.trim() })} />
                <input className="input" aria-label="Nombre de la wallet" placeholder="Nombre (ej. Ledger, Trust Wallet)" value={link.label} onChange={(e) => setLink({ ...link, label: e.target.value })} />
                <button className="btn btn-primary btn-block" disabled={!TRON_RE.test(link.address) || busy}>Vincular wallet</button>
              </form>
            )}
          </div>
        </div>
      </div>

      {confirmWd && (
        <Modal onClose={() => !busy && setConfirmWd(false)}>
          <h2 style={{ marginTop: 0 }}>{internal ? 'Confirmar envío' : 'Confirmar retiro'}</h2>
          {internal && <div className="kv"><span>Destinatario</span><span>{dest.name}</span></div>}
          <div className="kv"><span>Red</span><span>TRON Nile (TRC20)</span></div>
          <div className="kv"><span>Dirección</span><span className="num">{shortAddr(wd.address)}</span></div>
          <div className="kv"><span>Monto</span><b className="num">{fmtUsdt(amt)} USDT</b></div>
          <div className="kv"><span>Comisión</span><span className="green">Gratis</span></div>
          <div className="notice" style={{ margin: '12px 0' }}>Sale por la red de prueba TRON Nile y no se puede revertir. No se mueve dinero real.</div>
          <div className="row">
            <button className="btn btn-ghost" style={{ flex: 1 }} disabled={busy} onClick={() => setConfirmWd(false)}>Cancelar</button>
            <button className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={withdraw}>{busy ? 'Enviando…' : 'Confirmar'}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
