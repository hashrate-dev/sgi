import { fmtUsd, fmtUsdt, fmtDate, shortAddr, TX_LABEL } from '../format.js';
import { useApp } from '../store.jsx';

const STATUS = {
  completed: ['ok', 'Completado'],
  pending: ['pending', 'En cola'],
  sending: ['pending', 'Enviando'],
  broadcast: ['pending', 'Confirmando'],
  failed: ['fail', 'Fallido'],
  review: ['pending', 'En revisión'],
};

export default function TxTable({ txs, compact }) {
  const { wallet } = useApp();
  const explorer = wallet?.network?.explorer;
  if (!txs) return <div className="empty">Cargando…</div>;
  if (!txs.length) return <div className="empty">Todavía no hay movimientos</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>Tipo</th><th>Monto</th>{!compact && <th>Precio</th>}<th className="hide-sm">Detalle</th>
            {!compact && <th className="hide-sm">Comisión</th>}<th>Fecha</th><th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {txs.map((t) => {
            const l = TX_LABEL[t.type];
            const plus = t.type === 'buy' || t.type === 'deposit';
            return (
              <tr key={t.id}>
                <td><span className={l.c} style={{ fontWeight: 600 }}>{l.t}</span></td>
                <td className="num">
                  <div style={{ fontWeight: 600 }}>{plus ? '+' : '-'}{fmtUsdt(t.usdt)} USDT</div>
                  {t.usd != null && <div className="muted" style={{ fontSize: 12 }}>{t.type === 'buy' ? 'Pagaste' : 'Recibiste'} {fmtUsd(t.usd)}</div>}
                </td>
                {!compact && <td className="num">{t.price ? t.price.toFixed(4) : '—'}</td>}
                <td className="hide-sm muted" style={{ fontSize: 13 }}>
                  {t.cardLast4 ? `Tarjeta •••• ${t.cardLast4}` : t.network === 'INTERNAL' ? `Interna · ${t.type === 'deposit' ? 'de' : 'a'} ${t.counterparty ? `${t.counterparty.name} (ID ${t.counterparty.uid})` : shortAddr(t.address)}` : t.address ? `${t.network} ${shortAddr(t.address)}` : '—'}
                  {t.txHash && explorer && <div><a href={explorer + t.txHash} target="_blank" rel="noreferrer">Ver en Tronscan ↗</a></div>}
                  {!t.txHash && t.type === 'deposit' && t.network !== 'INTERNAL' && <div style={{ fontSize: 11 }}>Depósito de prueba</div>}
                  {t.note && <div className="red" style={{ fontSize: 11 }}>{t.note}</div>}
                </td>
                {!compact && <td className="num hide-sm muted">{t.feeUsd ? fmtUsd(t.feeUsd) : t.feeUsdt ? `${fmtUsdt(t.feeUsdt)} USDT` : '—'}</td>}
                <td className="muted" style={{ fontSize: 13 }}>{fmtDate(t.createdAt)}</td>
                <td><span className={'badge ' + (STATUS[t.status]?.[0] ?? 'pending')}>{STATUS[t.status]?.[1] ?? t.status}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
