import { useMemo, useRef, useState } from 'react';

// Gráfico de línea del precio con área, eje Y recesivo y cursor + tooltip al pasar el mouse
export default function PriceChart({ data, color = '#0ECB81', height = 220, intervalSec = 3 }) {
  const ref = useRef();
  const [hover, setHover] = useState(null);
  const W = 600, H = height, PAD_R = 56, PAD_T = 10, PAD_B = 22;
  const geo = useMemo(() => {
    if (!data?.length) return null;
    const min = Math.min(...data), max = Math.max(...data);
    const span = max - min || 0.0001;
    const lo = min - span * 0.15, hi = max + span * 0.15;
    const x = (i) => (i / (data.length - 1)) * (W - PAD_R);
    const y = (v) => PAD_T + (1 - (v - lo) / (hi - lo)) * (H - PAD_T - PAD_B);
    const line = data.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const ticks = [hi - (hi - lo) * 0.15, (hi + lo) / 2, lo + (hi - lo) * 0.15];
    return { x, y, line, ticks };
  }, [data, H]);

  if (!geo) return <div className="empty" style={{ height }}>Cargando precio…</div>;

  const onMove = (e) => {
    const r = ref.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(data.length - 1, Math.round((px / (W - PAD_R)) * (data.length - 1))));
    setHover(i);
  };
  const hv = hover != null ? data[hover] : null;
  const secsAgo = hover != null ? (data.length - 1 - hover) * intervalSec : 0;

  return (
    <div className="price-chart" style={{ position: 'relative' }}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block', touchAction: 'pan-y' }}
        onPointerDown={onMove} onPointerMove={onMove} onPointerLeave={() => setHover(null)} onPointerCancel={() => setHover(null)}>
        <defs>
          <linearGradient id="pc-g" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity=".22" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {geo.ticks.map((t) => (
          <g key={t}>
            <line x1="0" x2={W - PAD_R} y1={geo.y(t)} y2={geo.y(t)} stroke="#2b3139" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <text x={W - PAD_R + 8} y={geo.y(t) + 4} fill="#5e6673" fontSize="11">{t.toFixed(4)}</text>
          </g>
        ))}
        <path d={`${geo.line} L${W - PAD_R},${H - PAD_B} L0,${H - PAD_B} Z`} fill="url(#pc-g)" />
        <path d={geo.line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hv != null && (
          <>
            <line x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD_T} y2={H - PAD_B} stroke="#848e9c" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            <circle cx={geo.x(hover)} cy={geo.y(hv)} r="4" fill={color} stroke="#181a20" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </>
        )}
        <text x="0" y={H - 6} fill="#5e6673" fontSize="11">hace {Math.round(((data.length - 1) * intervalSec) / 60)} min</text>
        <text x={W - PAD_R} y={H - 6} fill="#5e6673" fontSize="11" textAnchor="end">ahora</text>
      </svg>
      {hv != null && (
        <div className="viz-tip" style={{ left: `${(geo.x(hover) / W) * 100}%`, top: 0, bottom: 'auto' }}>
          <b className="num">{hv.toFixed(5)}</b> USD<br />
          <span className="muted">{secsAgo ? `hace ${secsAgo} s` : 'ahora'}</span>
        </div>
      )}
    </div>
  );
}
