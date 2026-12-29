import { useId, useMemo } from 'react';

// Isotipo de hashrate (verde): bloque + arco
export const HashMark = ({ size = 28 }) => {
  const gid = 'hr' + useId().replace(/:/g, ''); // propio: si otro logo está oculto, no se pierde el color
  return (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <defs>
      <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#4ADE80" />
        <stop offset="1" stopColor="#16A34A" />
      </linearGradient>
    </defs>
    <rect x="2" y="20" width="10" height="10" rx="2.5" fill={`url(#${gid})`} />
    <path d="M4.5 2H16a14 14 0 0 1 14 14v11.5a2.5 2.5 0 0 1-2.5 2.5h-5a2.5 2.5 0 0 1-2.5-2.5V16a4 4 0 0 0-4-4H4.5A2.5 2.5 0 0 1 2 9.5v-5A2.5 2.5 0 0 1 4.5 2z" fill={`url(#${gid})`} />
  </svg>
  );
};

export const Logo = ({ size = 28 }) => (
  <span className="logo">
    <HashMark size={size} />
    hashpay
  </span>
);

export const Coin = ({ usd }) => <span className={'coin' + (usd ? ' usd' : '')}>{usd ? '$' : '₮'}</span>;

export function Sparkline({ data, color }) {
  const path = useMemo(() => {
    if (!data?.length) return '';
    const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
    return data.map((v, i) => `${i ? 'L' : 'M'}${(i / (data.length - 1)) * 300},${76 - ((v - min) / span) * 72}`).join(' ');
  }, [data]);
  return (
    <svg className="spark" viewBox="0 0 300 80" preserveAspectRatio="none">
      <defs>
        <linearGradient id="sg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {path && <path d={`${path} L300,80 L0,80 Z`} fill="url(#sg)" />}
      <path d={path} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Modal({ children, onClose, className = '' }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={'modal ' + className} role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}
