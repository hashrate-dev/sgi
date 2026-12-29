import { useEffect } from 'react';

// Teclado de PIN grande para el celular (en la PC también acepta el teclado físico)
export default function PinPad({ value, onChange, disabled }) {
  const press = (k) => {
    if (disabled) return;
    if (k === 'del') onChange(value.slice(0, -1));
    else if (value.length < 4) onChange(value + k);
  };
  useEffect(() => {
    const on = (e) => {
      if (e.target.matches?.('input, textarea')) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  return (
    <div>
      <div className="pin-dots" role="status" aria-label={`${value.length} de 4 números ingresados`}>
        {[0, 1, 2, 3].map((i) => <i key={i} className={i < value.length ? 'on' : ''} />)}
      </div>
      <div className="pin-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) => k === '' ? <span key={i} /> : (
          <button key={i} type="button" disabled={disabled} onClick={() => press(k)} aria-label={k === 'del' ? 'Borrar' : k}>{k === 'del' ? '⌫' : k}</button>
        ))}
      </div>
    </div>
  );
}
