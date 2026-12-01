import { db } from "../db.js";

const EQUIPO_ID = "equipo_z15k_300ksol";
const NUMERO_SERIE = "Z15K-300";
const MODELO = "Antminer - Z15 K";
const PROCESADOR = "300 kSol/s";
const MARCA = "Bitmain";

type Row = { marca_equipo?: string | null; modelo?: string | null; procesador?: string | null };

function compact(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** Antminer Z15 K, no el Z15 Pro. */
function isZ15kModel(modelo: string): boolean {
  const key = compact(modelo);
  return key.includes("z15k") && !key.includes("z15pro");
}

function ksolValue(procesador: string): number | null {
  const match = procesador.toLowerCase().replace(/\s+/g, "").match(/(\d+(?:[.,]\d+)?)k\/?sols?/);
  if (!match?.[1]) return null;
  const n = Number(match[1].replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Deja el Z15 K de 300 kSol/s en el catálogo de pedidos, sin publicarlo en la tienda. */
export async function ensureZ15k300Equipo(): Promise<void> {
  const rows = (await db
    .prepare("SELECT marca_equipo, modelo, procesador FROM equipos_asic WHERE lower(modelo) LIKE '%z15%'")
    .all()) as Row[];

  const family = rows.filter((row) => isZ15kModel(String(row.modelo ?? "")));
  if (family.some((row) => ksolValue(String(row.procesador ?? "")) === 300)) return;

  const sibling = family[0];
  const marca = String(sibling?.marca_equipo ?? "").trim() || MARCA;
  const modelo = String(sibling?.modelo ?? "").trim() || MODELO;

  await db
    .prepare(
      `INSERT INTO equipos_asic (id, numero_serie, fecha_ingreso, marca_equipo, modelo, procesador, precio_usd, mp_visible, mp_sort_order, mp_hashrate_sell_enabled)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0)`
    )
    .run(EQUIPO_ID, NUMERO_SERIE, new Date().toISOString(), marca, modelo, PROCESADOR);
}
