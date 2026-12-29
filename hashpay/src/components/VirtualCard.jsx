import { useId, useMemo } from 'react';
import { HashMark } from './ui.jsx';

const CX = 214, CY = 206; // centro de los arcos: repiten la curva del isotipo
const RADII = Array.from({ length: 15 }, (_, i) => 34 + i * 13);
const arc = (r) => `M0 ${CY - r}H${CX}A${r} ${r} 0 0 1 ${CX + r} ${CY}V260`;

// Bloques de luz sobre los arcos. La posición sale de los últimos 4 números: cada tarjeta es distinta.
function blocks(seed) {
  let s = Number(seed) || 2718;
  const rnd = () => (s = (s * 16807 + 11) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) rnd();
  const out = [];
  for (let i = 0; i < 80 && out.length < 11; i++) {
    const r = RADII[3 + Math.floor(rnd() * 12)];
    const a = (rnd() * 88 * Math.PI) / 180;
    const b = { x: CX + r * Math.sin(a), y: CY - r * Math.cos(a), deg: (a * 180) / Math.PI, w: 5 + rnd() * 13, o: 0.35 + rnd() * 0.65, k: i };
    // Lejos de los textos: etiqueta, número y datos del pie
    const onText = b.y < 54 || b.y > 182 || (b.y > 126 && b.y < 174 && b.x < 316) || b.x > 392;
    const close = out.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < 16);
    if (!onText && !close) out.push(b);
  }
  return out;
}

function Art({ seed }) {
  const id = useId().replace(/:/g, '');
  const dots = useMemo(() => blocks(seed), [seed]);
  return (
    <svg className="vcard-art" viewBox="0 0 400 252" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'f'} x1="0" y1="0" x2="1" y2="0">
          <stop offset=".22" stopColor="#fff" stopOpacity="0" /><stop offset=".62" stopColor="#fff" stopOpacity=".6" /><stop offset="1" stopColor="#fff" />
        </linearGradient>
        <mask id={id + 'm'} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="252"><rect width="400" height="252" fill={`url(#${id}f)`} /></mask>
        <linearGradient id={id + 's'} gradientUnits="userSpaceOnUse" x1="120" y1="0" x2="400" y2="252">
          <stop offset="0" stopColor="#a7f3c4" /><stop offset=".5" stopColor="#4ade80" /><stop offset="1" stopColor="#0f7a52" />
        </linearGradient>
      </defs>
      <g mask={`url(#${id}m)`} fill="none" stroke={`url(#${id}s)`}>
        {RADII.map((r, i) => <path key={r} d={arc(r)} strokeWidth={i % 4 === 1 ? 1.6 : 0.8} opacity={i % 4 === 1 ? 0.6 : 0.3} />)}
        {[3, 7, 12].map((i, n) => <path key={i} className="vcard-pulse" d={arc(RADII[i])} pathLength="100" stroke="#d6ffe4" strokeWidth="1.8" strokeLinecap="round" style={{ animationDelay: `${n * -2.6}s` }} />)}
        {dots.map((d) => <rect key={d.k} x={-d.w / 2} y="-2.5" width={d.w} height="5" rx="1.4" fill="#86efac" stroke="none" opacity={d.o} transform={`translate(${d.x} ${d.y}) rotate(${d.deg})`} />)}
      </g>
    </svg>
  );
}

const Chip = () => (
  <svg className="vcard-chip" viewBox="0 0 46 34" aria-hidden="true">
    <defs><linearGradient id="vc-chip" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3fff7" /><stop offset=".45" stopColor="#a9c9b6" /><stop offset=".6" stopColor="#dff3e7" /><stop offset="1" stopColor="#6f9580" /></linearGradient></defs>
    <rect width="46" height="34" rx="7" fill="url(#vc-chip)" />
    <path d="M0 11.5h14M0 22.5h14M32 11.5h14M32 22.5h14M14 0v34M32 0v34M14 17h18" stroke="#17452f" strokeOpacity=".55" strokeWidth="1.1" fill="none" />
  </svg>
);

// data: { number, cvv } solo mientras el usuario pidió ver los datos
export default function VirtualCard({ card, data }) {
  const exp = card ? `${String(card.expMonth).padStart(2, '0')}/${String(card.expYear).slice(-2)}` : 'MM/AA';
  const groups = data ? data.number.match(/.{4}/g) : ['••••', '••••', '••••', card?.last4 ?? '••••'];

  // Inclinación y reflejo siguiendo el mouse (en pantallas táctiles queda quieta)
  const move = (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget, b = el.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    el.style.setProperty('--ry', `${(x - 0.5) * 9}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * 9}deg`);
    el.style.setProperty('--mx', `${x * 100}%`);
    el.style.setProperty('--my', `${y * 100}%`);
  };
  const leave = (e) => ['--rx', '--ry', '--mx', '--my'].forEach((k) => e.currentTarget.style.removeProperty(k));

  return (
    <div className={'vcard' + (card?.frozen ? ' frozen' : '')} onPointerMove={move} onPointerLeave={leave}>
      <Art seed={card?.last4} />
      <div className="vcard-glare" />
      <div className="vcard-in">
      <div className="vcard-top">
        <span className="vcard-logo"><HashMark size={26} />hashpay</span>
        <span className="vcard-tag">Débito virtual</span>
      </div>
      <div className="vcard-mid">
        <Chip />
        <svg width="20" height="22" viewBox="0 0 20 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 7.5a7 7 0 0 1 0 7M8 4.5a13 13 0 0 1 0 13M13 1.5a19 19 0 0 1 0 19" /></svg>
      </div>
      <div className="vcard-num num">{groups.map((g, i) => <span key={i} className={g[0] === '•' ? 'dots' : ''}>{g}</span>)}</div>
      <div className="vcard-foot">
        <div className="vcard-holder"><small>Titular</small><b>{card?.holder ?? 'TU NOMBRE'}</b></div>
        <div><small>Vence</small><b className="num">{exp}</b></div>
        <div><small>Código</small><b className="num">{data?.cvv ?? '•••'}</b></div>
      </div>
      </div>
      {card?.frozen && <div className="vcard-ice"><span>❄ Congelada</span></div>}
    </div>
  );
}
