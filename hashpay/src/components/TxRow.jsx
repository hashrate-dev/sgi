import { fmtUsd, fmtUsdt } from '../format.js';
import { describe, STATUS } from '../txinfo.js';

// Fila de una operación (Inicio e Historial). El estado solo aparece si todavía no terminó.
export default function TxRow({ t, onClick, timeOnly }) {
  const d = describe(t);
  const st = t.status === 'completed' ? null : STATUS[t.status] ?? ['pending', t.status];
  const when = new Date(t.createdAt);
  const time = when.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  const extra = t.usd != null ? fmtUsd(t.usd) : t.feeUsdt ? `Comisión ${fmtUsdt(t.feeUsdt)}` : '';
  return (
    <button className="tx-row v2" onClick={onClick}>
      <span className={'tx-ic ' + d.tone}>{d.icon}</span>
      <span className="tx-main">
        <b>{d.title}{st && <span className={'badge ' + st[0]}>{st[1]}</span>}</b>
        <span className="muted">{timeOnly ? time : `${when.toLocaleDateString('es', { day: 'numeric', month: 'short' })}, ${time}`} · {d.sub}</span>
      </span>
      <span className="tx-amt">
        <b className={'num ' + (d.tone === 'in' ? 'green' : '')}>{d.tone === 'in' ? '+' : '-'}{fmtUsdt(t.usdt)} USDT</b>
        {extra && <span className="muted num">{extra}</span>}
      </span>
      <span className="tx-chev">›</span>
    </button>
  );
}
