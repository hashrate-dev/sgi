import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, go } from '../store.jsx';
import { fmtUsdt } from '../format.js';
import VirtualCard from './VirtualCard.jsx';
import Icon from './icons.jsx';

// Acceso a la tarjeta virtual desde Inicio y Tarjetas
export default function VirtualCardBox() {
  const { wallet, online } = useApp();
  const [card, setCard] = useState(undefined); // undefined = cargando, null = sin tarjeta
  useEffect(() => { api.get('/pay').then((d) => setCard(d.card)).catch(() => {}); }, [wallet?.balanceUsdt, online]);
  if (card === undefined) return null;
  return (
    <section className={'card vbox' + (card ? '' : ' empty-card')}>
      <VirtualCard card={card} />
      <div className="vbox-body">
        <h2>{card ? 'Tu tarjeta de débito virtual' : 'Pagá con tu tarjeta de débito virtual'}</h2>
        <p className="muted">
          {card
            ? 'Cada pago se debita directo de tu billetera Hashpay, sin comisión.'
            : 'Creala gratis con un PIN de 4 números. Cada pago se debita directo de tu billetera Hashpay, sin comisión.'}
        </p>
        <div className="muted">Disponible para pagar</div>
        <div className="num vbox-bal">{wallet ? fmtUsdt(wallet.balanceUsdt) : '—'} USDT</div>
        <button className="btn btn-primary btn-block" onClick={() => go(card ? 'pay?view=tap' : 'pay')}>
          <Icon name={card ? 'tap' : 'plus'} size={20} />{card ? 'Acercar celular para pagar' : 'Crear mi tarjeta virtual'}
        </button>
        {card && <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => go('pay')}>Otras formas de pagar</button>}
      </div>
    </section>
  );
}
