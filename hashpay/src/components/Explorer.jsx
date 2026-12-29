import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import { STATUS } from '../txinfo.js';

const final = (s) => s === 'completed' || s === 'failed';

export function TxLink({ hash, children = 'Tronscan ↗' }) {
  const { wallet } = useApp();
  const base = wallet?.network?.explorer;
  if (!hash || !base) return null;
  return <a className="explorer-link" href={base + hash} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{children}</a>;
}

export function AddressLink({ address, children = 'Tronscan ↗' }) {
  const { wallet } = useApp();
  const base = wallet?.network?.explorerAddress;
  if (!address || !base) return null;
  return <a className="explorer-link" href={base + address} target="_blank" rel="noreferrer">{children}</a>;
}

// Estado y enlace de una operación en las listas cortas
export function MiniChain({ t }) {
  const st = t.status === 'completed' ? null : STATUS[t.status] ?? ['pending', t.status];
  if (!st && !t.txHash) return null;
  return (
    <span className="mini-chain">
      {st && <span className={'badge ' + st[0]}>{st[1]}</span>}
      <TxLink hash={t.txHash} />
    </span>
  );
}

// Seguimiento de una operación recién creada: espera el hash y la confirmación en Nile
export function ChainStatus({ id, code, status, txHash }) {
  const { refreshWallet } = useApp();
  const [cur, setCur] = useState({ status: status || 'pending', txHash });
  useEffect(() => {
    if (final(cur.status)) return;
    let stop = false;
    const load = async () => {
      try {
        let next;
        if (code) {
          const { charge } = await api.get('/pay/charges/' + code);
          next = { status: charge.chainStatus || 'pending', txHash: charge.txHash };
        } else {
          const t = (await api.get('/transactions?limit=50')).transactions.find((x) => x.id === id);
          if (t) next = { status: t.status, txHash: t.txHash, note: t.note };
        }
        if (stop || !next) return;
        setCur(next);
        if (final(next.status)) refreshWallet();
      } catch {}
    };
    const t = setInterval(load, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [id, code, cur.status, refreshWallet]);
  const st = STATUS[cur.status] ?? ['pending', cur.status];
  return (
    <div className="chain-status" role="status">
      <div className="row between" style={{ gap: 8 }}>
        <span className="muted">TRON Nile (TRC20)</span>
        <span className={'badge ' + st[0]}>{st[1]}</span>
      </div>
      <div style={{ marginTop: 6 }}>
        {cur.txHash ? <TxLink hash={cur.txHash}>Ver transacción en Tronscan ↗</TxLink>
          : cur.status === 'failed' ? <span className="red">{cur.note || 'No se pudo enviar a la red de prueba'}</span>
          : <span className="muted">Enviando a la red de prueba…</span>}
      </div>
    </div>
  );
}
