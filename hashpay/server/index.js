// Servidor local. En Vercel se usa api/index.js y los archivos de dist los sirve Vercel.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import app, { onError } from './app.js';
import { PORT, ROOT } from './config.js';
import { background, syncOps } from './chain.js';

const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}
app.use(onError);
setInterval(() => background(syncOps()), 5_000).unref();
app.listen(PORT, () => console.log(`Hashpay en http://localhost:${PORT}`));
