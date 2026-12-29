import { Router } from 'express';

// Express 4 no captura errores de funciones async: este router los manda al manejador de errores
const wrap = (h) => (typeof h !== 'function' || h.length > 3 ? h : (req, res, next) => Promise.resolve(h(req, res, next)).catch(next));
export function asyncRouter() {
  const r = Router();
  for (const m of ['get', 'post', 'delete', 'use']) {
    const orig = r[m].bind(r);
    r[m] = (...args) => orig(...args.map(wrap));
  }
  return r;
}
