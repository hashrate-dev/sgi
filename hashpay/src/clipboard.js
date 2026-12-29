// Copia texto. navigator.clipboard solo existe en HTTPS/localhost: por la dirección del Wi-Fi se usa el método clásico.
export async function copyText(text) {
  text = String(text);
  try {
    if (navigator.clipboard) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* sigue con el método clásico */ }
  const t = document.createElement('textarea');
  t.value = text;
  t.readOnly = true; // no abre el teclado del celular
  t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.appendChild(t);
  t.select();
  t.setSelectionRange(0, text.length); // iOS
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* sin permiso */ }
  t.remove();
  return ok;
}
