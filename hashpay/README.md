# Hashpay · demo USD ⇄ USDT

Billetera de demostración con cuentas compartidas: distintas personas pueden registrarse y enviarse USDT simulados.
No se conecta a ninguna blockchain ni procesa pagos reales.

Es un proyecto independiente dentro de este repositorio. El despliegue de `sgi` (Root Directory `client`) no lo incluye.

## Uso local

Requiere Node 24.

```powershell
npm ci
npm run build
npm start          # http://localhost:4000
npm test
```

En local la base es `data/app.db` y la clave de cifrado se genera en `data/secrets.json`.

## Seguridad

- Contraseñas y PIN con scrypt.
- Sesiones guardadas en la base (solo el hash del token), en cookie `httpOnly`, `SameSite=Lax` y `Secure` en producción. Cerrar sesión invalida el token.
- Transferencias en una transacción: los dos saldos y el historial se guardan juntos o no se guarda nada.
- Límites de intentos para login, registro, búsquedas, envíos, pagos y confirmaciones de contraseña.

## Publicación

Pensado para un proyecto de Vercel propio con Root Directory `hashpay`. `api/index.js` ejecuta la API y la base vive en Turso.
Variables: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` y `APP_SECRET`.
