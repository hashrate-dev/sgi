/**
 * Meses que entran en gráficos, promedios y “vs. mes anterior”.
 * Un año ya cerrado conserva los 12 meses. En el año en curso, el mes calendario
 * entra solo si ya tiene movimiento: si no, no se dibuja en cero ni se compara
 * contra el mes anterior (eso producía un −100% el primer día del mes).
 */
export function includedMonthEndIndex(year: number, hasMovement: readonly boolean[], now = new Date()): number {
  const len = hasMovement.length;
  if (len === 0) return -1;
  const y = now.getFullYear();
  if (year < y) return len - 1;
  if (year > y) return -1;
  const open = Math.min(now.getMonth(), len - 1);
  if (hasMovement[open]) return open;
  return open - 1;
}
