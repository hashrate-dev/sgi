import { FEES, LIMITS } from './config.js';
import { HttpError } from './db.js';
import { getPrice } from './market.js';

const num = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new HttpError(400, 'Monto inválido');
  return n;
};

// Comprar: el usuario paga X USD con tarjeta y recibe USDT
export function quoteBuy(usdAmount) {
  const usd = num(usdAmount);
  if (usd < LIMITS.minUsd || usd > LIMITS.maxUsd)
    throw new HttpError(400, `El monto debe estar entre ${LIMITS.minUsd} y ${LIMITS.maxUsd} USD`);
  const price = getPrice();
  const usdCents = Math.round(usd * 100);
  const feeCents = Math.round(usdCents * FEES.buyPct);
  const usdtMicro = Math.floor(((usdCents - feeCents) / 100 / price) * 1e6);
  return { side: 'buy', price, usdCents, feeCents, usdtMicro, feeUsdtMicro: 0 };
}

// Vender: el usuario entrega X USDT y recibe USD en la tarjeta
export function quoteSell(usdtAmount) {
  const usdt = num(usdtAmount);
  if (usdt < LIMITS.minUsdt || usdt > LIMITS.maxUsdt)
    throw new HttpError(400, `El monto debe estar entre ${LIMITS.minUsdt} y ${LIMITS.maxUsdt} USDT`);
  const price = getPrice();
  const usdtMicro = Math.round(usdt * 1e6);
  const grossCents = Math.floor((usdtMicro / 1e6) * price * 100);
  const feeCents = Math.round(grossCents * FEES.sellPct);
  return { side: 'sell', price, usdtMicro, feeCents, usdCents: grossCents - feeCents, feeUsdtMicro: 0 };
}

export const quoteToJson = (q) => ({
  side: q.side,
  price: q.price,
  usd: q.usdCents / 100,
  usdt: q.usdtMicro / 1e6,
  feeUsd: q.feeCents / 100,
});
