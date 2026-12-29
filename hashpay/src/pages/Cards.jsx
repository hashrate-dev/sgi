import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import VirtualCardBox from '../components/VirtualCardBox.jsx';
import { useApp } from '../store.jsx';
import { query } from '../query.js';
import { luhn, cardBrand, BRAND_LABEL } from '../format.js';
import Icon from '../components/icons.jsx';
import BankCard from '../components/BankCard.jsx';
import { Modal } from '../components/ui.jsx';

const EMPTY = { number: '', exp: '', cvv: '', holder: '', password: '', consent: false };
const IDLE_MS = 2 * 60 * 1000; // por seguridad, el formulario se borra tras 2 min sin actividad

// Vista previa: solo primeros 4 y últimos 4 dígitos visibles
function maskPreview(d, amex) {
  const len = amex ? 15 : 16;
  const shown = (d || '').split('').map((c, i) => (i < 4 || i >= Math.max(d.length - 4, 4) ? c : '•')).join('');
  const full = shown + '•'.repeat(Math.max(0, len - shown.length));
  return amex ? `${full.slice(0, 4)} ${full.slice(4, 10)} ${full.slice(10)}` : full.replace(/(.{4})/g, '$1 ').trim();
}

export default function Cards() {
  const { notify } = useApp();
  const [cards, setCards] = useState(null);
  const [max, setMax] = useState(5);
  const [f, setF] = useState(EMPTY);
  const [cvvFocus, setCvvFocus] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const [delPw, setDelPw] = useState('');
  const [adding, setAdding] = useState(query().get('add') === '1');
  const idle = useRef();
  const closeForm = () => { clearTimeout(idle.current); setF(EMPTY); setErr(''); setCvvFocus(false); setAdding(false); window.history.replaceState(null, '', '#/cards'); };

  const load = (d) => { setCards(d.cards); setMax(d.max); };
  useEffect(() => { api.get('/cards').then(load); }, []);

  // Borrado automático por inactividad + al salir de la página
  const touch = () => {
    clearTimeout(idle.current);
    idle.current = setTimeout(() => { setF(EMPTY); setErr(''); notify('Formulario de tarjeta borrado por inactividad'); }, IDLE_MS);
  };
  useEffect(() => () => { clearTimeout(idle.current); setF(EMPTY); }, []);
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); touch(); };

  const digits = f.number.replace(/\D/g, '');
  const brand = cardBrand(digits);
  const maxLen = brand === 'amex' ? 15 : 16;
  const numberOk = digits.length >= 13 && luhn(digits);
  const [mm, yy] = f.exp.split('/');
  const now = new Date();
  const expOk = /^\d{2}$/.test(mm || '') && /^\d{2}$/.test(yy || '') && +mm >= 1 && +mm <= 12 &&
    (2000 + +yy > now.getFullYear() || (2000 + +yy === now.getFullYear() && +mm >= now.getMonth() + 1));
  const cvvOk = brand === 'amex' ? /^\d{4}$/.test(f.cvv) : /^\d{3}$/.test(f.cvv);
  const holderOk = f.holder.trim().length >= 3;
  const ready = numberOk && expOk && cvvOk && holderOk && f.consent && f.password && !busy;
  const full = cards && cards.length >= max;

  const onNumber = (e) => {
    const d = e.target.value.replace(/\D/g, '').slice(0, 19);
    set({ number: d.replace(/(.{4})/g, '$1 ').trim() });
  };
  const onExp = (e) => {
    let d = e.target.value.replace(/\D/g, '').slice(0, 4);
    if (d.length > 2) d = d.slice(0, 2) + '/' + d.slice(2);
    set({ exp: d });
  };

  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (!numberOk) return setErr('Número de tarjeta inválido');
    if (!expOk) return setErr('Vencimiento inválido o tarjeta vencida');
    if (!cvvOk) return setErr('CVV inválido');
    setBusy(true);
    try {
      // Solo marca + últimos 4 + vencimiento + titular. El número completo y el CVV nunca salen del navegador.
      const d = await api.post('/cards', {
        brand, last4: digits.slice(-4), expMonth: +mm, expYear: 2000 + +yy,
        holder: f.holder, consent: f.consent, password: f.password,
      });
      load(d); closeForm();
      notify('Tarjeta agregada de forma segura');
    } catch (e2) { setErr(e2.message); setF((x) => ({ ...x, password: '' })); }
    setBusy(false);
  };

  const makeDefault = async (id) => {
    try { load(await api.post(`/cards/${id}/default`)); notify('Tarjeta predeterminada actualizada'); } catch (e) { notify(e.message, true); }
  };

  const confirmDelete = async () => {
    setBusy(true);
    try { load(await api.del('/cards/' + del.id, { password: delPw })); setDel(null); setDelPw(''); notify('Tarjeta eliminada'); }
    catch (e) { notify(e.message, true); setDelPw(''); }
    setBusy(false);
  };

  return (
    <>
      <div className="page-title">Tarjetas</div>
      <div className="duo cards-duo">
        <div className="card">
          <div className="row between" style={{ marginBottom: 14 }}>
            <div><h2 style={{ margin: 0 }}>Tarjetas bancarias</h2><div className="muted" style={{ fontSize: 13 }}>Para comprar USDT o cobrar tus ventas</div></div>
            <span className="muted num">{cards?.length ?? 0} / {max}</span>
          </div>
          {!cards ? <div className="empty">Cargando…</div> : (
            <div className="saved-cards">
              {cards.map((c) => (
                  <div key={c.id} className="saved-card">
                    <BankCard brand={c.brand} number={`•••• •••• •••• ${c.last4}`} holder={c.holder} dim={c.expired}
                      exp={`${String(c.expMonth).padStart(2, '0')}/${String(c.expYear).slice(-2)}`}
                      badge={c.expired ? <span className="badge fail">Vencida</span> : c.isDefault ? <span className="badge default">Predeterminada</span> : null} />
                    <div className="row between" style={{ marginTop: 10 }}>
                      <div className="muted" style={{ fontSize: 12 }}>{BRAND_LABEL[c.brand]} terminada en {c.last4}</div>
                      <div className="row" style={{ gap: 6 }}>
                        {!c.isDefault && !c.expired && <button className="btn btn-ghost btn-sm" onClick={() => makeDefault(c.id)}>Predeterminar</button>}
                        <button className="btn btn-ghost btn-sm danger" onClick={() => setDel(c)}>Eliminar</button>
                      </div>
                    </div>
                  </div>
                ))}
              {!full && <button className="add-card" onClick={() => setAdding(true)}><Icon name="plus" size={28} /><b>Agregar tarjeta</b><span className="muted">Crédito o débito</span></button>}
            </div>
          )}
          {full && <div className="muted" style={{ fontSize: 13, marginTop: 12 }}>Llegaste al máximo de {max} tarjetas. Eliminá una para agregar otra.</div>}
          <details className="more" style={{ marginTop: 18 }}>
            <summary>🔒 Nunca guardamos el número completo ni el CVV. Ver cómo protegemos tus datos</summary>
            <ul className="muted">
              <li>El número completo y el CVV nunca salen de tu navegador. Solo guardamos marca, últimos 4 dígitos, vencimiento y titular.</li>
              <li>En producción la tarjeta la procesa un proveedor certificado PCI-DSS y nosotros solo guardamos un token.</li>
              <li>Agregar o eliminar una tarjeta pide tu contraseña, y los intentos están limitados.</li>
              <li>El formulario se borra al cerrarlo o tras 2 minutos sin actividad.</li>
            </ul>
          </details>
        </div>
        <VirtualCardBox />
      </div>

      {adding && cards && !full && (
        <Modal onClose={() => !busy && !digits && closeForm()} className="wide">
        <form className="stack" onSubmit={submit} autoComplete="on">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Agregar tarjeta</h2>
            <button type="button" className="link-btn" onClick={closeForm}>Cancelar</button>
          </div>

          <div style={{ maxWidth: 380, width: '100%', margin: '4px auto 8px' }}>
            <BankCard brand={digits ? brand : 'other'} number={maskPreview(digits, brand === 'amex')} holder={f.holder.toUpperCase()} exp={f.exp} cvv={f.cvv} flipped={cvvFocus} />
          </div>

          {full && <div className="notice">Llegaste al máximo de {max} tarjetas. Eliminá una para agregar otra.</div>}

          <fieldset disabled={full} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <label className="field"><span className="row between"><span>Número de tarjeta</span>
              {digits.length > 0 && <b className={numberOk ? 'green' : 'muted'}>{BRAND_LABEL[brand]}{numberOk ? ' ✓' : ''}</b>}</span>
              <input className={'input num' + (digits.length >= maxLen && !numberOk ? ' invalid' : '')} inputMode="numeric" autoComplete="cc-number" spellCheck={false}
                placeholder="0000 0000 0000 0000" value={f.number} onChange={onNumber} required />
            </label>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <label className="field" style={{ flex: 1 }}><span>Vencimiento</span>
                <input className={'input num' + (f.exp.length === 5 && !expOk ? ' invalid' : '')} inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" value={f.exp} onChange={onExp} required />
              </label>
              <label className="field" style={{ flex: 1 }}><span>CVV</span>
                <input className="input num" inputMode="numeric" autoComplete="cc-csc" type="password" placeholder={brand === 'amex' ? '••••' : '•••'}
                  maxLength={brand === 'amex' ? 4 : 3} value={f.cvv} onFocus={() => setCvvFocus(true)} onBlur={() => setCvvFocus(false)}
                  onChange={(e) => set({ cvv: e.target.value.replace(/\D/g, '') })} required />
              </label>
            </div>
            <label className="field"><span>Titular (como figura en la tarjeta)</span>
              <input className="input" autoComplete="cc-name" spellCheck={false} value={f.holder} maxLength={60}
                onChange={(e) => set({ holder: e.target.value.replace(/[^\p{L} .'-]/gu, '') })} required />
            </label>

            <label className="consent">
              <input type="checkbox" checked={f.consent} onChange={(e) => set({ consent: e.target.checked })} />
              <span>
                Declaro ser el titular de esta tarjeta o estar autorizado a usarla, y autorizo a Hashpay a usarla para las compras y
                acreditaciones que yo confirme. Acepto el tratamiento de mis datos según la Política de Privacidad.
              </span>
            </label>

            <label className="field"><span>Confirmá con tu contraseña de Hashpay</span>
              <input className="input" type="password" autoComplete="current-password" value={f.password}
                onChange={(e) => set({ password: e.target.value })} required />
            </label>

            {err && <div className="error">{err}</div>}
            <button className="btn btn-primary btn-block" disabled={!ready}>{busy ? 'Guardando…' : '🔒 Guardar tarjeta'}</button>
          </fieldset>
          <div className="muted" style={{ fontSize: 11, textAlign: 'center' }}>
            <b>Modo de prueba: no pongas una tarjeta real.</b> Usá 4242 4242 4242 4242, un vencimiento futuro y cualquier CVV.
          </div>
        </form>
        </Modal>
      )}

      {del && (
        <Modal onClose={() => !busy && (setDel(null), setDelPw(''))}>
          <h2 style={{ marginTop: 0 }}>Eliminar tarjeta</h2>
          <p className="muted">Vas a eliminar la tarjeta {BRAND_LABEL[del.brand]} terminada en <b>{del.last4}</b>. Las operaciones ya realizadas no se modifican.</p>
          <label className="field"><span>Confirmá con tu contraseña</span>
            <input className="input" type="password" autoComplete="current-password" autoFocus value={delPw} onChange={(e) => setDelPw(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && delPw && confirmDelete()} />
          </label>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn btn-ghost" style={{ flex: 1 }} disabled={busy} onClick={() => { setDel(null); setDelPw(''); }}>Cancelar</button>
            <button className="btn btn-red" style={{ flex: 1 }} disabled={busy || !delPw} onClick={confirmDelete}>{busy ? 'Eliminando…' : 'Eliminar'}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
