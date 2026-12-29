import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { api } from './api.js';
import { copyText } from './clipboard.js';
import Toasts from './components/Toasts.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function useRoute() {
  const get = () => window.location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => { setRoute(get()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
export const go = (r) => { window.location.hash = '/' + r; };

export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined);
  const [wallet, setWallet] = useState(null);
  const [market, setMarket] = useState(null);
  const [online, setOnline] = useState(true);
  const [outdated, setOutdated] = useState(false);
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const push = useCallback((t) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((ts) => [...ts.slice(-4), { ...t, id }]);
    setTimeout(() => dismiss(id), t.duration || 4000);
  }, [dismiss]);
  const notify = useCallback((msg, err = false) => push({ kind: err ? 'error' : 'success', title: msg }), [push]);

  const copy = useCallback(async (text, msg) => {
    const ok = await copyText(text);
    notify(ok ? msg : 'No se pudo copiar. Mantené apretado el texto para copiarlo.', !ok);
  }, [notify]);

  const refreshWallet = useCallback(async () => {
    try { setWallet(await api.get('/wallet')); } catch (e) { if (e.status === 401) setUser(null); }
  }, []);

  useEffect(() => {
    api.get('/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null));
    let fails = 0; // 2 fallas seguidas = sin conexión (evita parpadeos)
    const load = () => api.get('/market').then((m) => { fails = 0; setMarket(m); setOnline(true); }).catch(() => { if (++fails >= 2) setOnline(false); });
    load();
    const t = setInterval(() => !document.hidden && load(), 10000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!user) return setWallet(null);
    refreshWallet();
    const t = setInterval(() => !document.hidden && refreshWallet(), 15000);
    return () => clearInterval(t);
  }, [user, online, refreshWallet]);

  // Mientras hay operaciones en camino en Nile se consulta más seguido
  const busyChain = !!wallet?.pending;
  useEffect(() => {
    if (!busyChain) return;
    const t = setInterval(() => !document.hidden && refreshWallet(), 4000);
    return () => clearInterval(t);
  }, [busyChain, refreshWallet]);

  // ¿Se publicó una versión nueva mientras la pestaña estaba abierta?
  useEffect(() => {
    const mine = document.querySelector('script[src*="/assets/index-"]')?.getAttribute('src');
    if (!mine) return; // modo desarrollo
    const check = () => fetch('/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((h) => {
      const m = /\/assets\/index-[\w-]+\.js/.exec(h);
      if (m && m[0] !== mine) setOutdated(true);
    }).catch(() => {});
    const onShow = () => !document.hidden && check();
    const t = setInterval(check, 60000);
    document.addEventListener('visibilitychange', onShow);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onShow); };
  }, []);

  // Notificaciones de USDT recibidos (envíos internos y depósitos on-chain)
  useEffect(() => {
    if (!user) return;
    let stop = false;
    const check = async () => {
      try {
        const { notifications } = await api.get('/notifications');
        if (stop || !notifications.length) return;
        for (const n of notifications) {
          push({
            kind: 'deposit',
            duration: 8000,
            title: `${n.charge ? 'Te pagaron ' : '+'}${n.usdt.toLocaleString('en-US', { maximumFractionDigits: 6 })} USDT${n.charge ? '' : ' recibidos'}`,
            body: n.charge
              ? `De ${n.from ? `${n.from.name} (ID ${n.from.uid})` : 'un usuario Hashpay'} · Cobro con tarjeta virtual`
              : n.internal
              ? `De ${n.from ? `${n.from.name} (ID ${n.from.uid})` : 'un usuario Hashpay'} · Envío Hashpay en Nile`
              : 'Depósito on-chain confirmado · TRON Nile (TRC20)',
            href: '#/history?id=' + n.id,
          });
        }
        await api.post('/notifications/ack', { upTo: notifications[notifications.length - 1].id });
        refreshWallet();
      } catch {}
    };
    check();
    const t = setInterval(() => !document.hidden && check(), 10000);
    return () => { stop = true; clearInterval(t); };
  }, [user, push, refreshWallet]);

  const logout = async () => { await api.post('/auth/logout'); setUser(null); go('dashboard'); };

  return (
    <Ctx.Provider value={{ user, setUser, wallet, refreshWallet, market, online, outdated, notify, copy, logout }}>
      {children}
      <Toasts items={toasts} onClose={dismiss} />
    </Ctx.Provider>
  );
}
