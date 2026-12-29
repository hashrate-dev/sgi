export const fmtUsd = (n) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n ?? 0);
export const fmtUsdt = (n, d = 2) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: Math.max(d, 6) }).format(n ?? 0);
export const fmtDate = (s) =>
  new Date(s).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const shortAddr = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-6)}` : '');

export function luhn(num) {
  let sum = 0, alt = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = +num[i];
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return num.length >= 13 && sum % 10 === 0;
}

export function cardBrand(num) {
  if (/^4/.test(num)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'mastercard';
  if (/^3[47]/.test(num)) return 'amex';
  if (/^6(011|5)/.test(num)) return 'discover';
  return 'other';
}

export const BRAND_LABEL = { visa: 'VISA', mastercard: 'Mastercard', amex: 'AMEX', discover: 'Discover', other: 'Tarjeta' };

export const TX_LABEL = {
  buy: { t: 'Compra', c: 'green' },
  sell: { t: 'Venta', c: 'red' },
  withdraw: { t: 'Retiro', c: 'red' },
  deposit: { t: 'Depósito', c: 'green' },
};
