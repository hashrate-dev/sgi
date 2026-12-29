// Precio USDT/USD simulado. Depende solo de la hora, así todas las instancias muestran y cobran el mismo.
// Reemplazar por un feed real luego.
const STEP = 3000;
const noise = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x) - 0.5; };
const at = (n) =>
  1 + 0.00025 * Math.sin(n / 1900) + 0.0002 * Math.sin(n / 170) + 0.00015 * Math.sin(n / 23) + 0.0001 * Math.sin(n / 5.3) + 0.0003 * noise(n % 100003);
const step = () => Math.floor(Date.now() / STEP);
const DAY = 86_400_000 / STEP;

export const getPrice = () => Number(at(step()).toFixed(4));
export function getMarket() {
  const now = step();
  const price = at(now), open = at(now - DAY);
  const history = Array.from({ length: 120 }, (_, i) => at(now - 119 + i));
  const day = [...history, ...Array.from({ length: 288 }, (_, i) => at(now - i * 100))];
  return {
    pair: 'USDT/USD',
    price: getPrice(),
    change24h: Number((((price - open) / open) * 100).toFixed(3)),
    high24h: Number(Math.max(...day).toFixed(4)),
    low24h: Number(Math.min(...day).toFixed(4)),
    history: history.map((p) => Number(p.toFixed(5))),
    updatedAt: new Date().toISOString(),
  };
}
