import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { fmtUsd } from '../format.js';
import Icon from './icons.jsx';

// Piezas compartidas por Pagar, Enviar, Comprar/Vender y Billetera

// Opciones principales de una pantalla: [clave, ícono, texto]
export function Modes({ items, value, onChange }) {
  return (
    <div className="pay-modes" role="tablist" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map(([k, icon, t]) => (
        <button type="button" key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}><Icon name={icon} size={22} />{t}</button>
      ))}
    </div>
  );
}

// Monto grande con botones rápidos (número o [texto, valor]). `max` apaga los que no alcanzan.
export function Amount({ value, onChange, quick = [], max = Infinity, inputRef, label, unit = 'USDT', decimals = 6, foot }) {
  const { market } = useApp();
  const re = new RegExp(`^\\d*\\.?\\d{0,${decimals}}$`);
  const type = (e) => { const v = e.target.value.replace(',', '.'); if (re.test(v)) onChange(v); };
  return (
    <div className="pay-amount">
      <label>
        <span className="muted">{label}</span>
        <span className="pay-amount-row">
          <input ref={inputRef} className="num" inputMode="decimal" placeholder="0" aria-label={label} value={value}
            style={{ width: Math.max(1, value.length) + 0.4 + 'ch' }} onChange={type} />
          <b>{unit}</b>
        </span>
      </label>
      <div className="muted num" style={{ fontSize: 13 }}>{foot ?? `≈ ${fmtUsd((Number(value) || 0) * (market?.price ?? 1))}`}</div>
      {quick.length > 0 && (
        <div className="pay-quick">
          {quick.map((q) => {
            const [t, n] = Array.isArray(q) ? q : [q, q];
            return <button type="button" key={t} className={'chip-btn num' + (n > 0 && Number(value) === n ? ' on' : '')} disabled={!(n > 0) || n > max} onClick={() => onChange(String(n))}>{t}</button>;
          })}
        </div>
      )}
    </div>
  );
}

// Porcentajes de un saldo, redondeados hacia abajo
export const percents = (bal) => [['25%', 0.25], ['50%', 0.5], ['75%', 0.75], ['Máx', 1]].map(([t, p]) => [t, Math.max(0, Math.floor(bal * p * 100) / 100)]);

// Texto opcional: no ocupa lugar hasta que lo piden
export function Concept({ value, onChange, name = 'concepto', max = 60, placeholder = 'Ej.: almuerzo', hint }) {
  const [open, setOpen] = useState(!!value);
  if (!open) return <button type="button" className="link-btn pay-concept" onClick={() => setOpen(true)}>+ Agregar {name}</button>;
  return (
    <label className="field"><span style={{ textTransform: 'capitalize' }}>{name}</span>
      <input className="input" autoFocus={!value} maxLength={max} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

// Personas con las que ya operaste, sin repetir
export function recentPeople(txs, n = 4) {
  const seen = new Set();
  return txs.map((t) => t.counterparty).filter((c) => c && !seen.has(c.uid) && seen.add(c.uid)).slice(0, n);
}

// Elegir a quién: contactos recientes, o email / ID. Avisa con `onFound` cuando encuentra la cuenta.
export function Recipient({ to, onTo, rcpt, onRcpt, contacts, question, onFound }) {
  const [looking, setLooking] = useState(false);
  const [err, setErr] = useState('');
  const q = to.trim();
  useEffect(() => {
    onRcpt(null); setErr(''); setLooking(false);
    if (!/^\S+@\S+\.\S{2,}$/.test(q) && !/^\d{9}$/.test(q)) return;
    let stop = false;
    setLooking(true);
    const t = setTimeout(() => api.get('/wallet/recipient?q=' + encodeURIComponent(q))
      .then((d) => { if (!stop) { onRcpt(d); setTimeout(() => onFound?.(), 0); } })
      .catch((e) => !stop && setErr(e.message)).finally(() => !stop && setLooking(false)), 250);
    return () => { stop = true; clearTimeout(t); };
  }, [q]);
  if (rcpt) return (
    <div className="rcpt" style={{ marginTop: 0 }}>
      <span className="avatar lg">{rcpt.name[0].toUpperCase()}</span>
      <div style={{ flex: 1, minWidth: 0 }}><b>{rcpt.name}</b><div className="muted ellipsis" style={{ fontSize: 12 }}>{rcpt.email} · ID {rcpt.uid}</div></div>
      <button type="button" className="link-btn" onClick={() => onTo('')}>Cambiar</button>
    </div>
  );
  return (
    <>
      {contacts.length > 0 && (
        <div>
          <div className="muted pay-label">Recientes</div>
          <div className="pay-people">
            {contacts.map((c) => (
              <button type="button" key={c.uid} onClick={() => onTo(String(c.uid))} title={`ID ${c.uid}`}><span className="avatar lg">{c.name[0].toUpperCase()}</span><span className="ellipsis">{c.name}</span></button>
            ))}
          </div>
        </div>
      )}
      <label className="field"><span>{contacts.length ? 'O escribí su email o ID de cuenta' : question}</span>
        <input className="input" placeholder="nombre@email.com o 123456789" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} value={to} onChange={(e) => onTo(/^[\d\s]+$/.test(e.target.value) ? e.target.value.replace(/\s/g, '') : e.target.value)} />
      </label>
      {looking && <div className="muted" role="status" style={{ fontSize: 13 }}>Buscando cuenta…</div>}
      {err && <div className="error" role="alert">{err}</div>}
    </>
  );
}
