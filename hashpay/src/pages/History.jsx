import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApp, go } from '../store.jsx';
import { query } from '../query.js';
import Icon from '../components/icons.jsx';
import TxRow from '../components/TxRow.jsx';
import { AddressLink, TxLink } from '../components/Explorer.jsx';
import { fmtUsd, fmtUsdt, shortAddr } from '../format.js';
import { Modal } from '../components/ui.jsx';
import { categorize, CATS, STATUS, describe } from '../txinfo.js';

const FILTERS = [
  ['all', 'Todo'], ['buy', 'Compras'], ['sell', 'Ventas'], ['received', 'Recibidos'],
  ['sent', 'Enviados'], ['paid', 'Pagos'], ['charged', 'Cobros'], ['deposit', 'Depósitos'], ['withdraw', 'Retiros'],
];
const PERIODS = [['7', '7 días'], ['30', '30 días'], ['90', '90 días'], ['all', 'Todo']];
const PAGE = 25;

const dayKey = (d) => d.toISOString().slice(0, 10);
function dayLabel(d) {
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Hoy';
  if (d.toDateString() === y.toDateString()) return 'Ayer';
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function toCsv(rows) {
  const head = ['ID', 'Fecha', 'Tipo', 'Estado', 'USDT', 'USD', 'Comisión USD', 'Comisión USDT', 'Precio', 'Detalle', 'Dirección', 'Hash'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((t) => {
    const d = describe(t);
    return [t.id, new Date(t.createdAt).toLocaleString('es'), d.title, STATUS[t.status]?.[1] ?? t.status,
      (d.tone === 'in' ? '' : '-') + t.usdt, t.usd ?? '', t.feeUsd || '', t.feeUsdt || '', t.price ?? '', d.sub, t.address ?? '', t.txHash ?? ''].map(esc).join(',');
  });
  return '﻿' + [head.map(esc).join(','), ...lines].join('\n');
}

export default function History() {
  const { wallet, copy: copyTo } = useApp();
  const [txs, setTxs] = useState(null);
  const [f, setF] = useState('all');
  const [period, setPeriod] = useState('30');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [picked, setSel] = useState(null);
  const sel = picked && (txs?.find((t) => t.id === picked.id) ?? picked);

  useEffect(() => {
    const load = () => api.get('/transactions?limit=200').then((d) => setTxs(d.transactions)).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setShown(PAGE), [f, period, q]);
  // Desde Inicio se llega con ?id= y se abre esa operación
  const want = useRef(query().get('id'));
  useEffect(() => {
    if (!txs || !want.current) return;
    setSel(txs.find((t) => String(t.id) === want.current) ?? null);
    want.current = null;
  }, [txs]);

  const inPeriod = useMemo(() => {
    if (!txs) return [];
    if (period === 'all') return txs;
    const from = Date.now() - Number(period) * 86400000;
    return txs.filter((t) => new Date(t.createdAt).getTime() >= from);
  }, [txs, period]);

  const counts = useMemo(() => {
    const c = { all: inPeriod.length };
    for (const t of inPeriod) c[categorize(t)] = (c[categorize(t)] || 0) + 1;
    return c;
  }, [inPeriod]);

  const stats = useMemo(() => {
    let inU = 0, outU = 0, bought = 0, sold = 0;
    for (const t of inPeriod) {
      if (t.status === 'failed') continue;
      const c = categorize(t);
      if (CATS[c].tone === 'in') inU += t.usdt; else outU += t.usdt;
      if (c === 'buy') bought += t.usd || 0;
      if (c === 'sell') sold += t.usd || 0;
    }
    return { inU, outU, net: inU - outU, bought, sold };
  }, [inPeriod]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return inPeriod.filter((t) => (f === 'all' || categorize(t) === f) && (!s || [
      t.id, t.address, t.txHash, t.cardLast4, t.counterparty?.name, t.counterparty?.uid, describe(t).title,
    ].some((v) => v != null && String(v).toLowerCase().includes(s))));
  }, [inPeriod, f, q]);

  const groups = useMemo(() => {
    const out = [];
    for (const t of filtered.slice(0, shown)) {
      const d = new Date(t.createdAt);
      const k = dayKey(d);
      if (!out.length || out[out.length - 1].k !== k) out.push({ k, label: dayLabel(d), items: [] });
      out[out.length - 1].items.push(t);
    }
    return out;
  }, [filtered, shown]);

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hashpay-historial-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); // Safari en iPhone la lee más tarde
  };

  const copy = (v, label) => copyTo(v, label === 'Dirección' ? 'Dirección copiada' : label + ' copiado');

  // Solo los filtros que tienen algo (y el que está elegido)
  const filters = FILTERS.filter(([k]) => k === 'all' || counts[k] || k === f);
  return (
    <>
      <div className="page-title">Historial</div>
      <div className="duo hist">
        <div className="card">
          <div className="search"><Icon name="search" /><input className="input" type="search" aria-label="Buscar operaciones" placeholder="Buscar por nombre, ID, dirección o hash" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="pills chips">
            {filters.map(([k, t]) => (
              <button key={k} className={f === k ? 'on' : ''} aria-pressed={f === k} onClick={() => setF(k)}>{t}{counts[k] ? <span className="pill-count">{counts[k]}</span> : null}</button>
            ))}
          </div>

          {!txs ? <div className="empty">Cargando…</div> : !filtered.length ? (
            <div className="empty-cards" style={{ marginTop: 12 }}>
              <div style={{ fontSize: 36 }}>🧾</div>
              <b>No hay operaciones para mostrar</b>
              {(q || f !== 'all' || period !== 'all') && <button className="btn btn-ghost btn-sm" onClick={() => { setQ(''); setF('all'); setPeriod('all'); }}>Ver todas</button>}
            </div>
          ) : (
            <>
              {groups.map((g) => (
                <div key={g.k} className="tx-group">
                  <div className="tx-day">{g.label}</div>
                  {g.items.map((t) => <TxRow key={t.id} t={t} timeOnly onClick={() => setSel(t)} />)}
                </div>
              ))}
              {shown < filtered.length && <button className="btn btn-ghost btn-block" style={{ marginTop: 16 }} onClick={() => setShown(shown + PAGE)}>Ver más ({filtered.length - shown})</button>}
            </>
          )}
        </div>

        <div className="card hist-side">
          <div className="pills seg">
            {PERIODS.map(([k, t]) => <button key={k} className={period === k ? 'on' : ''} aria-pressed={period === k} onClick={() => setPeriod(k)}>{t}</button>)}
          </div>
          <div className="hist-net">
            <span className="muted">Balance del período</span>
            <b className={'num ' + (stats.net >= 0 ? 'green' : 'red')}>{stats.net >= 0 ? '+' : ''}{fmtUsdt(stats.net)} USDT</b>
            <small className="muted">{counts.all} {counts.all === 1 ? 'operación' : 'operaciones'}</small>
          </div>
          <div className="mini-stats">
            <div><span>Entró</span><b className="num green">+{fmtUsdt(stats.inU)}</b></div>
            <div><span>Salió</span><b className="num red">-{fmtUsdt(stats.outU)}</b></div>
            {(stats.bought > 0 || stats.sold > 0) && <><div><span>Pagado en compras</span><b className="num">{fmtUsd(stats.bought)}</b></div><div><span>Cobrado en ventas</span><b className="num">{fmtUsd(stats.sold)}</b></div></>}
          </div>
          <button className="btn btn-block" style={{ marginTop: 10 }} onClick={exportCsv} disabled={!filtered.length}><Icon name="download" />Descargar en Excel (CSV)</button>
        </div>
      </div>

      {sel && (() => {
        const d = describe(sel);
        const st = STATUS[sel.status] ?? ['pending', sel.status];
        return (
          <Modal onClose={() => setSel(null)}>
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <span className={'tx-ic lg ' + d.tone}>{d.icon}</span>
              <div className="muted" style={{ marginTop: 10 }}>{d.title}</div>
              <div className={'num ' + (d.tone === 'in' ? 'green' : '')} style={{ fontSize: 28, fontWeight: 800 }}>
                {d.tone === 'in' ? '+' : '-'}{fmtUsdt(sel.usdt)} USDT
              </div>
              <span className={'badge ' + st[0]}>{st[1]}</span>
            </div>
            <div className="detail">
              <div className="kv"><span>N° de operación</span><span className="num">#{sel.id}</span></div>
              <div className="kv"><span>Fecha</span><span>{new Date(sel.createdAt).toLocaleString('es', { dateStyle: 'long', timeStyle: 'medium' })}</span></div>
              {sel.usd != null && <div className="kv"><span>{d.c === 'buy' ? 'Pagaste' : 'Recibiste'}</span><b className="num">{fmtUsd(sel.usd)}</b></div>}
              {sel.price && <div className="kv"><span>Precio</span><span className="num">1 USDT = {sel.price.toFixed(4)} USD</span></div>}
              <div className="kv"><span>Comisión</span><span className="num">{sel.feeUsd ? fmtUsd(sel.feeUsd) : sel.feeUsdt ? `${fmtUsdt(sel.feeUsdt)} USDT` : 'Gratis'}</span></div>
              {sel.cardLast4 && <div className="kv"><span>Tarjeta</span><span>{sel.network === 'CARD' ? 'Virtual ' : ''}•••• {sel.cardLast4}</span></div>}
              {sel.counterparty && <div className="kv"><span>{d.c === 'sent' || d.c === 'paid' ? 'Destinatario' : 'Remitente'}</span><span>{sel.counterparty.name} · {sel.counterparty.email} · ID {sel.counterparty.uid}</span></div>}
              {sel.memo && <div className="kv"><span>Nota</span><span>“{sel.memo}”</span></div>}
              {sel.network && <div className="kv"><span>Red</span><span>{wallet?.network?.name ?? 'TRON Nile'} (TRC20)</span></div>}
              {sel.address && (
                <div className="kv"><span>{d.tone === 'in' ? 'Desde' : 'Hacia'}</span><span className="row" style={{ gap: 6 }}><span className="num">{shortAddr(sel.address)}</span><button className="link-btn" onClick={() => copy(sel.address, 'Dirección')}>Copiar</button><AddressLink address={sel.address} /></span></div>
              )}
              {sel.txHash && (
                <div className="kv"><span>Hash</span><span className="row" style={{ gap: 6 }}>
                  <span className="num">{shortAddr(sel.txHash)}</span>
                  <button className="link-btn" onClick={() => copy(sel.txHash, 'Hash')}>Copiar</button>
                  <TxLink hash={sel.txHash} />
                </span></div>
              )}
              {!sel.txHash && sel.status !== 'failed' && <div className="kv"><span>Hash</span><span className="muted">Enviando a la red…</span></div>}
              {sel.status === 'failed' && <div className="kv"><span>Motivo</span><span className="red">{sel.note || 'No se completó'}</span></div>}
            </div>
            {sel.counterparty && (d.c === 'sent' || d.c === 'paid') && (
              <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} onClick={() => go(`${d.c === 'sent' ? 'send' : 'pay'}?to=${sel.counterparty.uid}&amount=${sel.usdt}`)}>{d.c === 'sent' ? 'Repetir envío' : 'Repetir pago'}</button>
            )}
            <button className="btn btn-block" style={{ marginTop: 8 }} onClick={() => setSel(null)}>Cerrar</button>
          </Modal>
        );
      })()}
    </>
  );
}
