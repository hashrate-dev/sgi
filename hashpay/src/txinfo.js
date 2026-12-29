import { shortAddr } from './format.js';

// Categoría visible de cada operación
export function categorize(t) {
  if (t.type === 'buy') return 'buy';
  if (t.type === 'sell') return 'sell';
  if (t.network === 'INTERNAL') return t.type === 'deposit' ? 'received' : 'sent';
  if (t.network === 'CARD') return t.type === 'deposit' ? 'charged' : 'paid';
  return t.type === 'deposit' ? 'deposit' : 'withdraw';
}

export const CATS = {
  buy: { label: 'Compra de USDT', icon: '+', tone: 'in' },
  sell: { label: 'Venta de USDT', icon: '$', tone: 'out' },
  received: { label: 'Recibido', icon: '↙', tone: 'in' },
  sent: { label: 'Enviado', icon: '↗', tone: 'out' },
  paid: { label: 'Pago con tarjeta virtual', icon: '▭', tone: 'out' },
  charged: { label: 'Cobro', icon: '▭', tone: 'in' },
  deposit: { label: 'Depósito', icon: '↓', tone: 'in' },
  withdraw: { label: 'Retiro a wallet externa', icon: '↑', tone: 'out' },
};

export const STATUS = {
  completed: ['ok', 'Completado'], pending: ['pending', 'En cola'], sending: ['pending', 'Enviando'],
  broadcast: ['pending', 'Confirmando'], review: ['pending', 'En revisión'],
};

export function describe(t) {
  const c = categorize(t);
  const cp = t.counterparty;
  const title =
    c === 'received' ? `Recibido de ${cp?.name ?? 'usuario Hashpay'}`
    : c === 'sent' ? `Enviado a ${cp?.name ?? 'usuario Hashpay'}`
    : c === 'paid' ? `Pago a ${cp?.name ?? 'usuario Hashpay'}`
    : c === 'charged' ? `Cobro a ${cp?.name ?? 'usuario Hashpay'}`
    : c === 'deposit' && !t.txHash ? 'Depósito de prueba'
    : c === 'deposit' ? 'Depósito on-chain'
    : CATS[c].label;
  const sub =
    c === 'buy' || c === 'sell' ? `${t.cardLast4 ? `Tarjeta •••• ${t.cardLast4}` : 'Tarjeta'} · Precio ${t.price?.toFixed(4)}`
    : c === 'received' || c === 'sent' ? (t.memo ? `“${t.memo}” · ID ${cp?.uid ?? ''}` : `Transferencia interna${cp ? ` · ID ${cp.uid}` : ''}`)
    : c === 'paid' || c === 'charged' ? [t.cardLast4 ? `Tarjeta virtual •••• ${t.cardLast4}` : 'Tarjeta virtual', t.memo].filter(Boolean).join(' · ')
    : `${t.network} · ${shortAddr(t.address)}`;
  return { c, title, sub, tone: CATS[c].tone, icon: CATS[c].icon };
}

