import jsQR from 'jsqr';

// Lee un QR de un video o una imagen, todo dentro del navegador. Devuelve el texto o null.
export function readQr(source, w, h, maxSide = 800) {
  if (!w || !h) return null;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // PNG con fondo transparente
  g.drawImage(source, 0, 0, c.width, c.height);
  return jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data || null;
}

// Las fotos del celular son grandes y pueden tener el QR chico: prueba varios tamaños
export async function readQrFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const side of [800, 1400, 2200, 500]) {
      const text = readQr(img, img.naturalWidth, img.naturalHeight, side);
      if (text) return text;
    }
    return null;
  } finally { URL.revokeObjectURL(url); }
}
