import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api.js';
import { useApp, useRoute, go } from '../store.jsx';
import { query } from '../query.js';
import { readQr, readQrFile } from '../qrscan.js';
import { fmtUsd, fmtUsdt, fmtDate } from '../format.js';
import { Coin, Modal } from '../components/ui.jsx';
import Icon from '../components/icons.jsx';
import { Modes, Amount, Concept, Recipient, recentPeople } from '../components/MoneyForm.jsx';
import PinPad from '../components/PinPad.jsx';
import VirtualCard from '../components/VirtualCard.jsx';
import { ChainStatus, MiniChain } from '../components/Explorer.jsx';

const CH_STATUS = { open: ['pending', 'Esperando pago'], paid: ['ok', 'Pagado'], cancelled: ['fail', 'Cancelado'], expired: ['fail', 'Vencido'] };
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname);
// La cámara en vivo exige HTTPS o localhost. Sin eso, se saca una foto del QR.
const CAN_LIVE = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const showCode = (c) => c.slice(0, 4) + '-' + c.slice(4);
const chargeUrl = (code) => `${window.location.origin}/#/pay?c=${code}`;

// Acepta un código suelto o el link completo del QR
const parseCode = (text) => {
  const m = /[?&]c=([A-Za-z0-9]{8})\b/.exec(text);
  const c = m ? m[1].toUpperCase() : /^[A-Za-z0-9]{4}[- ]?[A-Za-z0-9]{4}$/.test(text.trim()) ? cleanCode(text) : '';
  return c;
};

// QR que muestra el celular del que paga (ver /pay/tap en el servidor)
const parseTap = (text) => /^hashpay:tap:([a-f0-9]{32})$/.exec(text.trim())?.[1] || '';
const NOT_CHARGE = 'Ese QR no es de un cobro de Hashpay';
const NOT_TAP = 'Ese QR no es de una tarjeta Hashpay. El cliente tiene que tocar “Acercar celular”.';

const Password = ({ value, onChange }) => (
  <label className="field"><span>Tu contraseña de Hashpay</span>
    <input className="input" type="password" autoComplete="current-password" value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);
const PinInput = ({ label, value, onChange }) => (
  <label className="field"><span>{label}</span>
    <input className="input pin-input num" type="password" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="••••"
      value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))} />
  </label>
);

function CreateCard({ onDone }) {
  const { notify } = useApp();
  const [f, setF] = useState({ pin: '', pin2: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.pin !== f.pin2) return setErr('Los dos PIN no coinciden');
    setBusy(true); setErr('');
    try { onDone((await api.post('/pay/card', { pin: f.pin, password: f.password })).card); notify('¡Tu tarjeta virtual está lista!'); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="card setup">
      <div>
        <VirtualCard />
        <p className="muted">Es gratis y cada pago se debita directo de tu billetera Hashpay. Se configura una sola vez.</p>
      </div>
      <form className="stack" onSubmit={submit}>
        <h2>Creá tu tarjeta virtual</h2>
        <p className="muted" style={{ margin: 0 }}>Elegí un PIN de 4 números: te lo vamos a pedir en cada pago. Después lo podés cambiar en Configuración.</p>
        <div className="pin-row">
          <PinInput label="PIN" value={f.pin} onChange={(pin) => setF({ ...f, pin })} />
          <PinInput label="Repetí el PIN" value={f.pin2} onChange={(pin2) => setF({ ...f, pin2 })} />
        </div>
        <Password value={f.password} onChange={(password) => setF({ ...f, password })} />
        {err && <div className="error">{err}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || f.pin.length < 4 || f.pin2.length < 4 || !f.password}>{busy ? 'Creando…' : 'Crear tarjeta'}</button>
      </form>
    </div>
  );
}

// Cada acción sensible vuelve a pedir la contraseña
const ACTIONS = {
  reveal: ['Ver datos de la tarjeta', 'Se muestran durante 30 segundos.', 'Mostrar'],
  pin: ['Cambiar PIN', 'El nuevo PIN también desbloquea los pagos.', 'Guardar PIN'],
  limits: ['Límites de pago', 'Frenan cualquier pago que los supere.', 'Guardar límites'],
  replace: ['Reemplazar tarjeta', 'Se genera un número nuevo y el actual deja de existir. Tu PIN y tus límites no cambian.', 'Reemplazar'],
};
function CardAction({ kind, card, onClose, onCard, onReveal }) {
  const { notify } = useApp();
  const [f, setF] = useState({ password: '', pin: '', pin2: '', limitTx: String(card.limitTx), limitDay: String(card.limitDay) });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [title, desc, cta] = ACTIONS[kind];
  const submit = async (e) => {
    e.preventDefault();
    if (kind === 'pin' && f.pin !== f.pin2) return setErr('Los dos PIN no coinciden');
    setBusy(true); setErr('');
    try {
      const d = await api.post('/pay/card/' + kind, f);
      if (kind === 'reveal') onReveal(d);
      else { onCard(d.card); notify({ pin: 'PIN actualizado', limits: 'Límites actualizados', replace: 'Tarjeta reemplazada' }[kind]); }
      onClose();
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <Modal onClose={onClose}>
      <h2 style={{ margin: 0 }}>{title}</h2>
      <p className="muted">{desc}</p>
      <form className="stack" onSubmit={submit}>
        {kind === 'pin' && (
          <div className="pin-row">
            <PinInput label="PIN nuevo" value={f.pin} onChange={(pin) => setF({ ...f, pin })} />
            <PinInput label="Repetí el PIN" value={f.pin2} onChange={(pin2) => setF({ ...f, pin2 })} />
          </div>
        )}
        {kind === 'limits' && (
          <div className="pin-row">
            {[['limitTx', 'Por pago (USDT)'], ['limitDay', 'Cada 24 h (USDT)']].map(([k, t]) => (
              <label key={k} className="field"><span>{t}</span>
                <input className="input num" inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(',', '.') })} />
              </label>
            ))}
          </div>
        )}
        <Password value={f.password} onChange={(password) => setF({ ...f, password })} />
        {err && <div className="error">{err}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || !f.password || (kind === 'pin' && (f.pin.length < 4 || f.pin2.length < 4))}>{cta}</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>Cancelar</button>
      </form>
    </Modal>
  );
}

function CardPanel({ card, onCard, onTap }) {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [action, setAction] = useState(null);
  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => setData(null), 30000);
    const hide = () => document.hidden && setData(null);
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', hide); };
  }, [data]);
  const freeze = async () => {
    try {
      const d = await api.post('/pay/card/freeze', { frozen: !card.frozen });
      onCard(d.card); setData(null);
      notify(d.card.frozen ? 'Tarjeta congelada: no se puede pagar con ella' : 'Tarjeta activa otra vez');
    } catch (e) { notify(e.message, true); }
  };
  return (
    <div className="card">
      <VirtualCard card={card} data={data} />
      <button className="btn btn-primary btn-block tap-btn" disabled={card.frozen || card.pinBlocked} onClick={() => { setData(null); onTap(); }}><Icon name="tap" size={22} />Acercar celular para pagar</button>
      <div className="vcard-actions">
        <button onClick={() => (data ? setData(null) : setAction('reveal'))}><Icon name={data ? 'eyeOff' : 'eye'} size={20} />{data ? 'Ocultar' : 'Ver datos'}</button>
        <button onClick={freeze}><Icon name="snow" size={20} />{card.frozen ? 'Activar' : 'Congelar'}</button>
        <button onClick={() => go('pay?view=config')}><Icon name="gear" size={20} />Configuración</button>
      </div>
      {card.pinBlocked && <div className="error" style={{ marginTop: 12 }}>PIN bloqueado por intentos fallidos. <button className="link-btn" onClick={() => setAction('pin')}>Crear uno nuevo</button></div>}
      <div className="row between" style={{ marginTop: 16, fontSize: 13 }}>
        <span className="muted">Usado en 24 h</span>
        <span className="num">{fmtUsdt(card.spentDay)} / {fmtUsdt(card.limitDay)} USDT</span>
      </div>
      <div className="progress"><div style={{ width: Math.min(100, (card.spentDay / card.limitDay) * 100) + '%' }} /></div>
      <div className="muted" style={{ marginTop: 12, fontSize: 12 }}>
        Tarjeta de prueba: paga dentro de Hashpay con tu saldo. Todavía no sirve en comercios Visa o Mastercard.
      </div>
      {action && <CardAction kind={action} card={card} onClose={() => setAction(null)} onCard={(c) => { onCard(c); setData(null); }} onReveal={setData} />}
    </div>
  );
}

// Configuración de la tarjeta, separada de la pantalla de pago
function CardConfig({ card, onCard }) {
  const [action, setAction] = useState(null);
  const rows = [
    ['pin', 'lock', 'Cambiar PIN', card.pinBlocked ? 'Bloqueado por intentos fallidos. Creá uno nuevo.' : 'Los 4 números que confirman cada pago'],
    ['limits', 'shield', 'Límites de pago', `${fmtUsdt(card.limitTx)} USDT por pago · ${fmtUsdt(card.limitDay)} USDT cada 24 h`],
    ['replace', 'card', 'Reemplazar tarjeta', 'Genera un número nuevo si se filtraron tus datos'],
  ];
  return (
    <>
      <button className="link-btn" style={{ marginBottom: 8 }} onClick={() => go('pay')}>← Volver a Pagar</button>
      <div className="page-title">Configuración de la tarjeta</div>
      <div className="card cfg">
        <div className="muted">Tarjeta virtual •••• {card.last4}</div>
        {rows.map(([k, icon, title, desc]) => (
          <button key={k} className="step-item" onClick={() => setAction(k)}>
            <Icon name={icon} size={20} className="yellow" />
            <span style={{ flex: 1, textAlign: 'left' }}><b>{title}</b><small>{desc}</small></span>
            <span className="tx-chev">›</span>
          </button>
        ))}
      </div>
      {action && <CardAction kind={action} card={card} onClose={() => setAction(null)} onCard={onCard} />}
    </>
  );
}

// Botón que lee el QR de una foto o imagen. Con `camera`, en el celular abre directo la cámara.
function QrFile({ camera, className, children, onCode, parse = parseCode, wrong = NOT_CHARGE }) {
  const { notify } = useApp();
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // permite volver a elegir la misma imagen
    if (!file) return;
    setBusy(true);
    const text = await readQrFile(file).catch(() => null);
    setBusy(false);
    const code = text && parse(text);
    if (code) onCode(code);
    else notify(text ? wrong : 'No se pudo leer el QR. Probá con una foto más cerca y con buena luz.', true);
  };
  return (
    <label className={'btn btn-block qr-file ' + className} aria-busy={busy}>
      {busy ? 'Leyendo QR…' : children}
      <input type="file" accept="image/*" capture={camera ? 'environment' : undefined} disabled={busy} onChange={pick} />
    </label>
  );
}

function Scanner({ onCode, onClose, parse = parseCode, wrong = NOT_CHARGE, title = 'Escaneá el QR del cobro', help = 'Poné el QR dentro del recuadro. Se lee solo.' }) {
  const video = useRef();
  const [err, setErr] = useState('');
  const [hint, setHint] = useState('');
  useEffect(() => {
    let stream, timer, stop = false;
    const tick = () => {
      if (stop) return;
      const v = video.current;
      const text = readQr(v, v.videoWidth, v.videoHeight);
      const code = text && parse(text);
      if (code) return onCode(code);
      if (text) setHint(wrong);
      timer = setTimeout(tick, 200);
    };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
      .then(async (s) => {
        stream = s;
        if (stop) return s.getTracks().forEach((t) => t.stop());
        video.current.srcObject = s;
        await video.current.play();
        tick();
      })
      .catch((e) => {
        if (stop) return;
        setErr(e.name === 'NotAllowedError' ? 'El navegador no tiene permiso para usar la cámara. Habilitalo desde el ícono junto a la dirección.'
          : e.name === 'NotFoundError' ? 'Este dispositivo no tiene cámara.'
          : 'No se pudo abrir la cámara. Puede estar usándola otra aplicación.');
      });
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal onClose={onClose}>
      <h2 style={{ marginTop: 0 }}>{title}</h2>
      {err ? <div className="error">{err}</div> : (
        <>
          <div className="scan-box"><video ref={video} className="scan" muted playsInline /><span className="scan-frame" /></div>
          <div className={hint ? 'red' : 'muted'} style={{ textAlign: 'center', marginTop: 10 }} role="status">{hint || help}</div>
        </>
      )}
      <QrFile className="btn-ghost mt" onCode={onCode} parse={parse} wrong={wrong}>Usar una imagen del QR</QrFile>
      <button className="btn btn-block" style={{ marginTop: 8 }} onClick={onClose}>Cerrar</button>
    </Modal>
  );
}

// Identificador del intento de pago (randomUUID no existe fuera de HTTPS)
const newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Confirmación de un pago: monto, a quién y PIN. Con `code` paga un cobro; con `direct`, a una persona.
function Checkout({ code, direct, card, onCard, onPaid, onClose }) {
  const { wallet, market, refreshWallet } = useApp();
  const [ch, setCh] = useState(direct ? { ...direct, merchant: direct.rcpt, status: 'open', mine: false } : null);
  const [err, setErr] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { if (code) api.get('/pay/charges/' + code).then((d) => setCh(d.charge)).catch((e) => setErr(e.message)); }, [code]);

  if (!ch) return <Modal onClose={onClose}>{err ? <><div className="error">{err}</div><button className="btn btn-block" style={{ marginTop: 16 }} onClick={onClose}>Cerrar</button></> : <div className="empty">Buscando el cobro…</div>}</Modal>;

  const pay = async () => {
    setBusy(true); setErr('');
    try {
      const d = direct
        ? await api.post('/pay/direct', { to: direct.to, amount: direct.amount, concept: direct.concept, key: direct.key, pin })
        : await api.post(`/pay/charges/${code}/pay`, { pin });
      setCh(d.charge); onCard(d.card); setDone(true); onPaid?.(); refreshWallet();
    } catch (e) {
      setErr(e.message); setPin('');
      // El servidor manda: puede haber cambiado el cobro o la tarjeta
      api.get('/pay').then((d) => onCard(d.card)).catch(() => {});
      if (code) api.get('/pay/charges/' + code).then((d) => setCh(d.charge)).catch(() => {});
    }
    setBusy(false);
  };

  if (done) return (
    <Modal onClose={onClose}>
      <div style={{ textAlign: 'center' }}>
        <div className="success-ring">✓</div>
        <h2 style={{ margin: '20px 0 4px' }}>Pago aprobado</h2>
        <div className="num" style={{ fontSize: 30, fontWeight: 800 }}>{fmtUsdt(ch.amount)} USDT</div>
        <div className="muted">a {ch.merchant.name}{ch.concept ? ` · ${ch.concept}` : ''}</div>
      </div>
      <div className="detail" style={{ marginTop: 16 }}>
        <div className="kv"><span>Tarjeta</span><span>Virtual •••• {card.last4}</span></div>
        <div className="kv"><span>Código</span><span className="num">{showCode(ch.code)}</span></div>
        <div className="kv"><span>Fecha</span><span>{fmtDate(ch.paidAt)}</span></div>
      </div>
      <ChainStatus code={ch.code} status={ch.chainStatus} txHash={ch.txHash} />
      <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} onClick={onClose}>Listo</button>
      <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => go('history')}>Ver historial</button>
    </Modal>
  );

  const bal = wallet?.balanceUsdt ?? 0;
  const block = ch.mine ? 'Este cobro es tuyo: tiene que pagarlo otra persona.'
    : ch.status !== 'open' ? { paid: 'Este cobro ya fue pagado.', cancelled: 'El cobro fue cancelado.', expired: 'El cobro venció.' }[ch.status]
    : card.frozen ? 'Tu tarjeta está congelada. Activala para pagar.'
    : card.pinBlocked ? 'PIN bloqueado. Creá uno nuevo en Configuración.'
    : wallet && ch.amount > bal ? `Saldo insuficiente: tenés ${fmtUsdt(bal)} USDT.` : '';
  return (
    <Modal onClose={busy ? undefined : onClose} className={block ? '' : 'checkout'}>
      <div style={{ textAlign: 'center' }}>
        <span className="avatar lg" style={{ margin: '0 auto 8px' }}>{ch.merchant.name[0].toUpperCase()}</span>
        <div className="muted">{ch.mine ? 'Tu cobro' : <>Pagás a <b style={{ color: 'var(--text)' }}>{ch.merchant.name}</b> · ID {ch.merchant.uid}</>}</div>
        <div className="num" style={{ fontSize: 34, fontWeight: 800, marginTop: 4 }}>{fmtUsdt(ch.amount)} USDT</div>
        <div className="muted num">≈ {fmtUsd(ch.amount * (market?.price ?? 1))} · Sin comisión</div>
        {ch.concept && <div style={{ marginTop: 6 }}>“{ch.concept}”</div>}
        {!block && <div className="row between pay-src"><span className="row" style={{ gap: 8 }}><Icon name="card" />Virtual •••• {card.last4}</span><span className="muted num">{fmtUsdt(bal)} USDT</span></div>}
      </div>
      {block ? (
        <><div className="error" style={{ marginTop: 16 }}>{block}</div><button className="btn btn-block" style={{ marginTop: 16 }} onClick={onClose}>Cerrar</button></>
      ) : (
        <div>
          <div className="muted" style={{ textAlign: 'center', marginTop: 14 }}>Ingresá tu PIN</div>
          <PinPad value={pin} onChange={(v) => { setPin(v); setErr(''); }} disabled={busy} />
          {err && <div className="error" role="alert" style={{ marginTop: 10 }}>{err}</div>}
          <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} disabled={pin.length < 4 || busy} onClick={pay}>{busy ? 'Procesando…' : `Pagar ${fmtUsdt(ch.amount)} USDT`}</button>
          <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} disabled={busy} onClick={onClose}>Cancelar</button>
        </div>
      )}
    </Modal>
  );
}

// Celular del que paga: muestra la tarjeta con un código que cambia cada minuto y espera a que lo lean
function TapPay({ card, onClose }) {
  const [qr, setQr] = useState('');
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    let stop = false, timer, end = 0, token = '';
    const tick = async () => {
      const ms = end - Date.now();
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
      if (ms <= 0) return setRound((n) => n + 1); // código nuevo
      try {
        const { charge } = await api.get('/pay/tap/' + token);
        if (stop) return;
        if (charge) { navigator.vibrate?.(80); return go('pay?c=' + charge); }
      } catch { /* sin conexión: reintenta hasta que venza */ }
      if (!stop) timer = setTimeout(tick, 1000);
    };
    (async () => {
      try {
        const d = await api.post('/pay/tap');
        if (stop) return;
        token = d.token; end = Date.now() + d.ttl - 5000; setErr('');
        const img = await QRCode.toDataURL('hashpay:tap:' + token, { margin: 0, width: 480, errorCorrectionLevel: 'M' });
        if (stop) return;
        setQr(img); tick();
      } catch (e) { if (!stop) { setErr(e.message); setQr(''); } }
    })();
    return () => { stop = true; clearTimeout(timer); };
  }, [round]);
  // Que no se apague la pantalla mientras espera (solo con HTTPS)
  useEffect(() => {
    let lock, gone = false;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; if (gone) l.release(); }).catch(() => {});
    return () => { gone = true; lock?.release().catch(() => {}); };
  }, []);
  return (
    <Modal onClose={onClose} className="tap">
      <div className="tap-card">
        <VirtualCard card={card} />
      </div>
      {err ? (
        <><div className="error" role="alert">{err}</div><button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => setRound((n) => n + 1)}>Reintentar</button></>
      ) : (
        <div className="tap-body">
          <div className="tap-qr">{qr ? <img src={qr} alt="Código para acercar al punto de cobro" /> : null}</div>
          <h2>Acercá el celular al punto de cobro</h2>
          <div className="muted" role="status">Mostrale esta pantalla a la cámara, a unos 15 cm. Vas a ver el monto antes de confirmar con tu PIN.</div>
          <div className="muted num" style={{ fontSize: 12, marginTop: 8 }}>El código cambia en {left} s</div>
        </div>
      )}
      <button className="btn btn-block" style={{ marginTop: 12 }} onClick={onClose}>Cerrar</button>
    </Modal>
  );
}

// Pago directo: se elige un contacto (o email/ID) y el monto, sin que la otra persona genere un cobro
function PayPerson({ onPay, contacts, preset, card }) {
  const { wallet } = useApp();
  const [f, setF] = useState({ to: '', amount: '', concept: '', ...preset });
  const [rcpt, setRcpt] = useState(null);
  const amountRef = useRef();
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const amount = Number(f.amount) || 0;
  const bal = wallet?.balanceUsdt ?? 0;
  const left = Math.max(0, card.limitDay - card.spentDay);
  const max = Math.min(bal, card.limitTx, left);
  const over = !wallet || amount <= max ? '' : amount > bal ? `No te alcanza: tenés ${fmtUsdt(bal)} USDT.`
    : amount > card.limitTx ? `Supera tu límite por pago (${fmtUsdt(card.limitTx)} USDT).` : `Supera tu límite diario: te quedan ${fmtUsdt(left)} USDT.`;
  const ready = rcpt && amount >= 0.01 && !over;
  return (
    <form className="pay-form" onSubmit={(e) => { e.preventDefault(); if (ready) onPay({ to: String(rcpt.uid), rcpt, amount, concept: f.concept.trim(), key: newKey() }); }}>
      <Recipient to={f.to} onTo={set('to')} rcpt={rcpt} onRcpt={setRcpt} contacts={contacts} question="¿A quién le pagás?" onFound={() => amountRef.current?.focus()} />
      <Amount label="¿Cuánto?" value={f.amount} onChange={set('amount')} quick={[5, 10, 20, 50]} max={max} inputRef={amountRef} />
      {over && <div className="error" role="alert">{over}</div>}
      <Concept value={f.concept} onChange={set('concept')} />
      <button className="btn btn-primary btn-block pay-cta" disabled={!ready}>
        {!rcpt ? 'Elegí a quién pagarle' : !(amount >= 0.01) ? 'Poné el monto' : `Pagar ${fmtUsdt(amount)} USDT a ${rcpt.name}`}
      </button>
      <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>Sin comisión · Lo confirmás con tu PIN</div>
    </form>
  );
}

// QR del cobro: queda esperando hasta que lo pagan
function ChargeQr({ charge, onChange, onClose }) {
  const { notify, copy, refreshWallet } = useApp();
  const [qr, setQr] = useState('');
  const [reading, setReading] = useState(false);
  const [tapped, setTapped] = useState(false);
  const url = chargeUrl(charge.code);
  useEffect(() => { QRCode.toDataURL(url, { margin: 0, width: 480 }).then(setQr); }, [url]);
  useEffect(() => {
    if (charge.status !== 'open') return;
    const t = setInterval(() => api.get('/pay/charges/' + charge.code).then((d) => {
      if (d.charge.status !== 'open') { onChange(d.charge); refreshWallet(); }
    }).catch(() => {}), tapped ? 1000 : 2500);
    return () => clearInterval(t);
  }, [charge.code, charge.status, tapped]);
  const onTap = async (token) => {
    setReading(false);
    try { await api.post(`/pay/charges/${charge.code}/tap`, { token }); setTapped(true); } catch (e) { notify(e.message, true); }
  };
  const share = async () => {
    if (!navigator.share) return copy(url, 'Link copiado');
    try { await navigator.share({ title: 'Cobro Hashpay', text: `Pagame ${charge.amount} USDT por Hashpay`, url }); } catch {}
  };
  const cancel = async () => {
    try { onChange((await api.post(`/pay/charges/${charge.code}/cancel`)).charge); onClose(); notify('Cobro cancelado'); } catch (e) { notify(e.message, true); }
  };
  if (reading) return (
    <Scanner parse={parseTap} wrong={NOT_TAP} title={`Cobrar ${fmtUsdt(charge.amount)} USDT`} onCode={onTap} onClose={() => setReading(false)}
      help="Pedile al cliente que toque “Acercar celular” y arrime la pantalla a la cámara." />
  );
  if (tapped && charge.status === 'open') return (
    <Modal onClose={onClose}>
      <div style={{ textAlign: 'center' }} role="status">
        <div className="tap-wait"><Icon name="tap" size={40} /></div>
        <h2 style={{ margin: '16px 0 4px' }}>Celular detectado</h2>
        <div className="num" style={{ fontSize: 30, fontWeight: 800 }}>{fmtUsdt(charge.amount)} USDT</div>
        <div className="muted">Esperando que el cliente confirme con su PIN…</div>
      </div>
      <button className="btn btn-block" style={{ marginTop: 16 }} onClick={() => setTapped(false)}>Volver a leer</button>
      <button className="btn btn-ghost btn-block danger" style={{ marginTop: 8 }} onClick={cancel}>Cancelar cobro</button>
    </Modal>
  );
  return (
    <Modal onClose={onClose}>
      <div style={{ textAlign: 'center' }}>
        {charge.status === 'paid' ? (
          <>
            <div className="success-ring">✓</div>
            <h2 style={{ margin: '20px 0 4px' }}>¡Cobrado!</h2>
            <div className="num green" style={{ fontSize: 30, fontWeight: 800 }}>+{fmtUsdt(charge.amount)} USDT</div>
            {charge.payer && <div className="muted">De {charge.payer.name} · ID {charge.payer.uid}</div>}
            <ChainStatus code={charge.code} status={charge.chainStatus} txHash={charge.txHash} />
          </>
        ) : charge.status === 'open' ? (
          <>
            <div className="num" style={{ fontSize: 30, fontWeight: 800 }}>{fmtUsdt(charge.amount)} USDT</div>
            {charge.concept && <div className="muted">{charge.concept}</div>}
            {qr && <img className="qr pay-qr" src={qr} alt="QR del cobro" />}
            <div className="muted" style={{ fontSize: 13 }}>Código para pagar</div>
            <button className="pay-code num" onClick={() => copy(showCode(charge.code), 'Código copiado')} aria-label="Copiar código">{showCode(charge.code)} <Icon name="copy" size={16} /></button>
            <div className="yellow" style={{ fontSize: 13, marginTop: 8 }}>Esperando el pago… Vence el {fmtDate(charge.expiresAt)}</div>
            {IS_LOCAL && <div className="notice" style={{ marginTop: 12, textAlign: 'left' }}>Abriste Hashpay en localhost, así que este QR no funciona en otro dispositivo. Entrá con el link público, o usá el código.</div>}
          </>
        ) : <div className="error">{CH_STATUS[charge.status][1]}</div>}
      </div>
      {charge.status === 'open' && (
        <>
          {CAN_LIVE
            ? <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} onClick={() => setReading(true)}><Icon name="tap" size={20} />Leer celular del cliente</button>
            : <QrFile camera className="btn-primary mt" onCode={onTap} parse={parseTap} wrong={NOT_TAP}><Icon name="tap" size={20} />Leer celular del cliente con una foto</QrFile>}
          <button className="btn btn-block" style={{ marginTop: 8 }} onClick={share}>Compartir link</button>
        </>
      )}
      <button className="btn btn-block" style={{ marginTop: 8 }} onClick={onClose}>Cerrar</button>
      {charge.status === 'open' && <button className="btn btn-ghost btn-block danger" style={{ marginTop: 8 }} onClick={cancel}>Cancelar cobro</button>}
    </Modal>
  );
}

export default function Pay() {
  const { online, notify, wallet } = useApp();
  useRoute(); // re-render cuando cambia ?c=
  const code = parseCode(query().get('c') || '');
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('person'); // person | code | charge
  const [preset, setPreset] = useState(() => (query().get('to') ? { to: query().get('to'), amount: query().get('amount') || '' } : null)); // datos de un pago que se repite
  const [txs, setTxs] = useState([]);
  const [direct, setDirect] = useState(null);
  const [round, setRound] = useState(0); // reinicia el formulario después de pagar
  const [typed, setTyped] = useState('');
  const [scan, setScan] = useState(false);
  const [tap, setTap] = useState(query().get('view') === 'tap');
  const [f, setF] = useState({ amount: '', concept: '' });
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.get('/pay').then(setData).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load, online]);
  useEffect(() => {
    const loadTxs = () => api.get('/transactions?limit=200').then((d) => setTxs(d.transactions.filter((t) => t.counterparty))).catch(() => {});
    loadTxs();
    const t = setInterval(loadTxs, 6000);
    return () => clearInterval(t);
  }, [wallet?.balanceUsdt, online]);
  // Personas con las que ya operaste, de la más reciente a la más vieja
  const people = useMemo(() => recentPeople(txs), [txs]);
  const repeat = (t) => {
    setPreset({ to: String(t.counterparty.uid), amount: String(t.usdt), concept: t.memo || '' });
    setMode('person'); setRound((n) => n + 1);
    document.querySelector('.pay-main')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const onCard = useCallback((card) => setData((d) => ({ ...d, card })), []);
  const onCharge = (ch) => { setOpen(ch); setData((d) => ({ ...d, charges: d.charges.map((c) => (c.code === ch.code ? ch : c)) })); };

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { charge } = await api.post('/pay/charges', f);
      setData((d) => ({ ...d, charges: [charge, ...d.charges] }));
      setOpen(charge); setF({ amount: '', concept: '' });
    } catch (x) { notify(x.message, true); }
    setBusy(false);
  };

  if (!data) return <div className="empty">{online ? 'Cargando…' : 'Sin conexión con el servidor. Reintentando…'}</div>;
  const { card, charges } = data;
  const waiting = charges.filter((c) => c.status === 'open');
  const moves = txs.filter((t) => t.network === 'CARD').slice(0, 6);

  // Sin tarjeta: solo el paso de creación. Una vez creada no vuelve a aparecer.
  if (!card) return (
    <>
      <div className="page-title">Pagar con tarjeta virtual</div>
      {code && <div className="notice" style={{ marginBottom: 16 }}>Tenés un pago esperando. Creá tu tarjeta virtual y seguimos con el pago.</div>}
      <CreateCard onDone={onCard} />
    </>
  );
  if (!code && query().get('view') === 'config') return <CardConfig card={card} onCard={onCard} />;
  return (
    <>
      <div className="page-title">Pagar con tarjeta virtual</div>
      <div className="pay-layout has-card">
        <CardPanel card={card} onCard={onCard} onTap={() => setTap(true)} />
        <div className="stack">
          <div className="card pay-main">
            <Modes value={mode} onChange={setMode} items={[['person', 'user', 'Pagar a alguien'], ['code', 'scan', 'Escanear QR'], ['charge', 'plus', 'Cobrar']]} />
            {mode === 'person' && <PayPerson key={round} onPay={setDirect} contacts={people} preset={preset} card={card} />}
            {mode === 'code' && (
              <form className="pay-form" onSubmit={(e) => { e.preventDefault(); go('pay?c=' + typed); setTyped(''); }}>
                <div className="pay-scan">
                  <Icon name="scan" size={44} />
                  <b>Leé el QR de quien te cobra</b>
                  <span className="muted">Vas a ver el monto antes de confirmar.</span>
                </div>
                {CAN_LIVE
                  ? <button type="button" className="btn btn-primary btn-block pay-cta" onClick={() => setScan(true)}>Abrir la cámara</button>
                  : <QrFile camera className="btn-primary pay-cta" onCode={(c) => go('pay?c=' + c)}>Sacarle una foto al QR</QrFile>}
                <QrFile className="btn-ghost" onCode={(c) => go('pay?c=' + c)}>Subir una imagen del QR</QrFile>
                <div className="field"><span>¿No tenés el QR? Escribí el código del cobro</span>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input code-input num" aria-label="Código del cobro" placeholder="ABCD-2345" autoCapitalize="characters" autoComplete="off" spellCheck={false} style={{ flex: 1, minWidth: 0 }}
                      value={typed.length > 4 ? showCode(typed) : typed} onChange={(e) => setTyped(cleanCode(e.target.value))} />
                    <button className="btn" disabled={typed.length < 8}>Continuar</button>
                  </div>
                </div>
              </form>
            )}
            {mode === 'charge' && (
              <form className="pay-form" onSubmit={create}>
                <Amount key={charges.length} label="¿Cuánto querés cobrar?" value={f.amount} onChange={(amount) => setF((p) => ({ ...p, amount }))} quick={[5, 10, 20, 50]} />
                <Concept key={'c' + charges.length} value={f.concept} onChange={(concept) => setF((p) => ({ ...p, concept }))} />
                <button className="btn btn-primary btn-block pay-cta" disabled={busy || !(Number(f.amount) >= 0.01)}>
                  {Number(f.amount) >= 0.01 ? `Cobrar ${fmtUsdt(Number(f.amount))} USDT` : 'Poné el monto'}
                </button>
                <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>Después elegís: mostrar el QR, leer el celular del cliente o mandar el link</div>
              </form>
            )}
          </div>
          <div className="card pay-moves">
            <div className="row between"><h3 style={{ margin: 0 }}>Últimos movimientos</h3><a href="#/history">Ver todo →</a></div>
            {waiting.map((c) => (
              <button key={c.code} className="charge-row" onClick={() => setOpen(c)}>
                <span className="tx-main"><b>Cobro de {fmtUsdt(c.amount)} USDT</b><span className="muted">{c.concept || showCode(c.code)} · {fmtDate(c.createdAt)}</span></span>
                <span className="badge pending">Esperando pago</span>
              </button>
            ))}
            {moves.map((t) => {
              const inb = t.type === 'deposit';
              return (
                <div key={t.id} className="mini-tx">
                  <span className={'tx-ic ' + (inb ? 'in' : 'out')}>{inb ? '↙' : '↗'}</span>
                  <div className="tx-main" style={{ flex: 1 }}><b>{inb ? 'Cobro a' : 'Pago a'} {t.counterparty.name}</b><span className="muted">{t.memo ? t.memo + ' · ' : ''}{fmtDate(t.createdAt)}</span><MiniChain t={t} /></div>
                  <div style={{ textAlign: 'right' }}>
                    <b className={'num ' + (inb ? 'green' : '')}>{inb ? '+' : '-'}{fmtUsdt(t.usdt)}</b>
                    {!inb && <div><button className="link-btn" style={{ fontSize: 12 }} aria-label={`Repetir el pago a ${t.counterparty.name}`} onClick={() => repeat(t)}>Repetir</button></div>}
                  </div>
                </div>
              );
            })}
            {!waiting.length && !moves.length && <div className="empty">Acá vas a ver tus pagos y cobros con la tarjeta.</div>}
          </div>
        </div>
      </div>
      {scan && <Scanner onClose={() => setScan(false)} onCode={(c) => { setScan(false); go('pay?c=' + c); }} />}
      {tap && !code && !card.frozen && !card.pinBlocked && <TapPay card={card} onClose={() => { setTap(false); if (query().get('view')) go('pay'); }} />}
      {code && <Checkout key={code} code={code} card={card} onCard={onCard} onClose={() => { setTap(false); go('pay'); }} />}
      {direct && <Checkout key={direct.key} direct={direct} card={card} onCard={onCard} onPaid={() => { setPreset(null); setRound((n) => n + 1); }} onClose={() => setDirect(null)} />}
      {open && <ChargeQr charge={open} onChange={onCharge} onClose={() => setOpen(null)} />}
    </>
  );
}
