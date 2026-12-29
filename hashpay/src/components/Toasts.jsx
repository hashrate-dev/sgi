export default function Toasts({ items, onClose }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={'toast ' + t.kind} style={t.href ? { cursor: 'pointer' } : undefined}
          onClick={() => { if (t.href) { window.location.hash = t.href.slice(1); onClose(t.id); } }}>
          <div className="toast-icon">{t.kind === 'error' ? '!' : t.kind === 'deposit' ? '₮' : '✓'}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="toast-title">{t.title}</div>
            {t.body && <div className="toast-body">{t.body}</div>}
          </div>
          <button className="toast-close" aria-label="Cerrar" onClick={(e) => { e.stopPropagation(); onClose(t.id); }}>×</button>
          <div className="toast-bar" style={{ animationDuration: (t.duration || 4000) + 'ms', background: t.kind === 'error' ? 'var(--red)' : undefined }} />
        </div>
      ))}
    </div>
  );
}
