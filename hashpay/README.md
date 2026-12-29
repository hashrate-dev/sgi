# Hashpay · demo USD ⇄ USDT

Billetera de demostración conectada a la red de prueba TRON Nile (USDT TRC20 sin valor real).
No procesa pagos reales: el cobro y el pago con tarjeta bancaria son simulados.

Es un proyecto independiente dentro de este repositorio. El despliegue de `sgi` (Root Directory `client`) no lo incluye.

## Red de prueba

- Solo funciona en TRON Nile. El nodo, el contrato de USDT y el explorador están fijos en `server/config.js`, y antes de firmar se verifica que el nodo sea Nile.
- Cada cuenta tiene su propia wallet de prueba. La llave se guarda cifrada con AES-256-GCM.
- Todos los movimientos son transferencias TRC20 visibles en [Nile Tronscan](https://nile.tronscan.org):
  - Compras y USDT de prueba: de la tesorería de Hashpay a la wallet del usuario. Cada usuario puede pedir 1000 USDT de prueba una vez cada 24 horas.
  - Ventas: de la wallet del usuario a la tesorería.
  - Envíos y pagos con tarjeta virtual: de la wallet de quien envía a la de quien recibe.
  - Retiros: de la wallet del usuario a la dirección externa.
  - Depósitos externos: se detectan solos al confirmarse en la red.
- El saldo se descuenta al iniciar la operación y se acredita cuando la red la confirma. Si falla, se devuelve.
- Cada wallet paga las comisiones de red con su propio TRX de Nile. Si no le alcanza, la tesorería le manda lo que falta.

### Fondos de prueba

La dirección de la tesorería aparece en **Billetera → Mis wallets**. Hay que cargarla con TRX y USDT de Nile desde el [faucet de Nile](https://nileex.io/join/getJoinPage).
Sin esos fondos, las operaciones responden que la tesorería no tiene saldo.

Al actualizar desde la versión simulada, las cuentas existentes reciben una wallet de Nile y su saldo e historial simulados se reinician.

## Uso local

Requiere Node 24.

```powershell
npm ci
npm run build
npm start          # http://localhost:4000
npm test
```

En local la base es `data/app.db` y las claves se generan en `data/secrets.json`. Las pruebas usan una red en memoria.

## Seguridad

- Contraseñas y PIN con scrypt.
- Sesiones guardadas en la base (solo el hash del token), en cookie `httpOnly`, `SameSite=Lax` y `Secure` en producción. Cerrar sesión invalida el token.
- Cada operación descuenta el saldo y queda encolada en una misma transacción. La transferencia se guarda firmada antes de transmitirla para no duplicarla.
- Límites de intentos para login, registro, búsquedas, envíos, pagos y confirmaciones de contraseña.

## Publicación

Pensado para un proyecto de Vercel propio con Root Directory `hashpay`. `api/index.js` ejecuta la API y la base vive en Turso.
Variables: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` y `APP_SECRET`. Opcionales: `TRONGRID_API_KEY` y `HOT_WALLET_PRIVATE_KEY`.
No cambies `APP_SECRET` una vez en uso: de él dependen las llaves de las wallets.
