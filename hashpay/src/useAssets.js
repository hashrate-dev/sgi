import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useApp } from './store.jsx';

// Portafolio del usuario. Si la carga falla, reintenta cada 5 s en vez de quedarse "Cargando".
export function useAssets() {
  const { wallet, online } = useApp();
  const [assets, setAssets] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let stop = false, t;
    const load = () => api.get('/wallet/assets')
      .then((d) => { if (!stop) { setAssets(d); setError(false); } })
      .catch(() => { if (!stop) { setError(true); t = setTimeout(load, 5000); } });
    load();
    return () => { stop = true; clearTimeout(t); };
  }, [wallet?.balanceUsdt, wallet?.pending, online]);
  return [assets, error];
}
