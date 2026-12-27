import { isAsicEquipmentSaleDocument } from "./asicDocumentKind";
import type { InvoiceDocumentContext } from "./invoiceDocumentContext";
import { stripTrailingInvoiceMonth } from "./invoiceLineItemDescription";
import { getReceiptSettlementRowKind } from "./receiptSettlementLine";
import type { ComprobanteType, LineItem } from "./types";

/** Prefijo de empresa en nombres de PDF ASIC (emisión / descarga). */
const ASIC_PDF_COMPANY = "HRS GROUP S.A";

/** Prefijo de recibos de billing ASIC: `HRS_GROUP_RC001161_PIROTTO_PABLO_BITMAIN_S21_….pdf` */
const ASIC_RECEIPT_PDF_PREFIX = "HRS_GROUP";

/** Caracteres inválidos en nombres de archivo (Windows + control). */
function stripInvalidFilenameChars(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    out += code < 32 || '<>:"/\\|?*'.includes(ch) ? " " : ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Segmento en MAYÚSCULAS, sin basura de filesystem. */
function filenameSegment(raw: string, fallback = ""): string {
  const cleaned = stripInvalidFilenameChars(String(raw ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*\/\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  return cleaned.toUpperCase();
}

/** Etiqueta de tipo de documento para el nombre de archivo (como en los PDF de referencia). */
export function asicPdfDocumentTypeLabel(
  type: ComprobanteType,
  opts?: {
    documentContext?: InvoiceDocumentContext;
    items?: LineItem[] | null;
  }
): string {
  const ctx = opts?.documentContext;
  if (ctx === "garantia-ande") {
    if (type === "Recibo Devolución") return "COMPROBANTE DEVOLUCION";
    return "COMPROBANTE GARANTIA";
  }
  if (type === "Factura") {
    if (ctx === "comprobante-pago" || isAsicEquipmentSaleDocument(opts?.items, ctx)) {
      return "COMPROBANTE PAGO";
    }
    return "FACTURA CREDITO";
  }
  if (type === "Recibo") return "RECIBO";
  if (type === "Recibo Devolución") return "RECIBO DEVOLUCION";
  return "NOTA DE CREDITO";
}

/** Descripción de equipo(s) para el nombre: MARCA MODELO PROCESADOR (espacios). */
export function asicPdfEquipmentLabel(items: LineItem[] | undefined | null): string {
  const labels: string[] = [];
  const seen = new Set<string>();

  for (const it of items ?? []) {
    let label = "";
    if (it.marcaEquipo || it.modeloEquipo || it.procesadorEquipo) {
      label = [it.marcaEquipo, it.modeloEquipo, it.procesadorEquipo].filter(Boolean).join(" ");
    } else if (it.garantiaMarca || it.garantiaModelo) {
      label = [it.garantiaMarca, it.garantiaModelo].filter(Boolean).join(" ");
    } else if (it.setupNombre) {
      label = it.setupNombre;
    } else if (it.reparacionNombre) {
      label = it.reparacionNombre;
    } else if (it.transporteFleteNombre) {
      label = it.transporteFleteNombre;
    } else if (it.serviceName) {
      label = it.serviceName;
    }
    const seg = filenameSegment(label);
    if (seg && !seen.has(seg)) {
      seen.add(seg);
      labels.push(seg);
    }
  }

  if (labels.length === 0) return "";
  // Varios equipos distintos: unir con + (sigue siendo un solo segmento legible).
  return labels.join(" + ");
}

/** MAYÚSCULAS y un solo `_` entre palabras. Sin tildes ni signos. */
function underscoreToken(raw: string): string {
  return stripInvalidFilenameChars(String(raw ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase();
}

/** "PIROTTO, PABLO" → PIROTTO_PABLO. "RIBBO DREYER, MERCEDES" → RIBBO_DREYER_MERCEDES. */
function receiptClientToken(clientName: string): string {
  const raw = String(clientName ?? "").trim();
  if (!raw) return "CLIENTE";
  const comma = raw.indexOf(",");
  if (comma >= 0) {
    const last = underscoreToken(raw.slice(0, comma));
    const first = underscoreToken(raw.slice(comma + 1));
    return [last, first].filter(Boolean).join("_") || "CLIENTE";
  }
  return underscoreToken(raw) || "CLIENTE";
}

function isReceiptPaymentOrAdjustmentLine(it: LineItem): boolean {
  if (getReceiptSettlementRowKind(it)) return true;
  const label = String(it.serviceName ?? it.service ?? it.reparacionNombre ?? "").trim();
  if (!label) return false;
  return (
    /^pago(\s+parcial)?\s+de\s+factura\b/i.test(label) ||
    /^ajuste\s*:/i.test(label) ||
    /^total\s+comprobante\b/i.test(label) ||
    /^servicio\s+asic$/i.test(label)
  );
}

/** Texto comercial del ítem (equipo, setup, reparación o flete), sin el mes de facturación. */
function receiptItemSourceLabel(it: LineItem): string {
  if (isReceiptPaymentOrAdjustmentLine(it)) return "";
  if (it.marcaEquipo || it.modeloEquipo || it.procesadorEquipo) {
    return [it.marcaEquipo, it.modeloEquipo, it.procesadorEquipo].filter(Boolean).join(" ");
  }
  if (it.setupNombre) return it.setupNombre;
  if (it.reparacionNombre) return it.reparacionNombre;
  if (it.transporteFleteNombre) return it.transporteFleteNombre;
  if (it.garantiaMarca || it.garantiaModelo) {
    return [it.garantiaMarca, it.garantiaModelo].filter(Boolean).join(" ");
  }
  return String(it.serviceName ?? it.service ?? "").trim();
}

/** Ítem(s) del recibo para el nombre del PDF. Varios ítems se concatenan con `_`. */
export function asicReciboPdfItemToken(items: LineItem[] | undefined | null): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const it of items ?? []) {
    const { label } = stripTrailingInvoiceMonth(receiptItemSourceLabel(it));
    const token = underscoreToken(label);
    if (!token || seen.has(token)) continue;
    seen.add(token);
    parts.push(token);
  }
  const joined = parts.join("_");
  if (joined.length <= 140) return joined;
  return joined.slice(0, 140).replace(/_+$/g, "");
}

function isAsicBillingRecibo(type: ComprobanteType, documentContext?: InvoiceDocumentContext): boolean {
  return type === "Recibo" && documentContext !== "garantia-ande";
}

/** Catálogo mínimo para reconocer una reparación cuando el ítem guardado solo tiene texto. */
export type AsicPdfFilenameCatalog = {
  reparacionNombres: string[];
  equipos: Array<{ marcaEquipo: string; modelo: string }>;
};

function foldLabel(raw: string): string {
  return stripInvalidFilenameChars(String(raw ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function commercialLabel(it: LineItem): string {
  return stripTrailingInvoiceMonth(receiptItemSourceLabel(it)).label.trim();
}

function dashParts(label: string): string[] {
  return stripTrailingInvoiceMonth(label).label.split(/\s*-\s*/).map((s) => s.trim()).filter(Boolean);
}

function repairNameFromLabel(label: string, names: string[]): string | null {
  const clean = stripTrailingInvoiceMonth(label).label.trim();
  if (!clean || names.length === 0) return null;
  const folded = foldLabel(clean);
  const exact = names.find((name) => foldLabel(name) === folded);
  if (exact) return exact.trim();
  const parts = dashParts(clean);
  if (parts.length >= 2) {
    const last = foldLabel(parts[parts.length - 1] ?? "");
    const hit = names.find((name) => foldLabel(name) === last);
    if (hit) return hit.trim();
  }
  return null;
}

function isEquipmentLine(it: LineItem): boolean {
  if (it.reparacionTipoId || String(it.reparacionNombre ?? "").trim()) return false;
  if (it.transporteFleteTipoId || String(it.transporteFleteNombre ?? "").trim()) return false;
  if (it.equipoId) return true;
  return Boolean(it.marcaEquipo && it.modeloEquipo);
}

function isRepairLine(it: LineItem, catalog?: AsicPdfFilenameCatalog): boolean {
  if (isReceiptPaymentOrAdjustmentLine(it)) return false;
  if (it.transporteFleteTipoId || String(it.transporteFleteNombre ?? "").trim()) return false;
  if (it.setupId || String(it.setupNombre ?? "").trim()) return false;
  if (it.reparacionTipoId || String(it.reparacionNombre ?? "").trim()) return true;
  if (isEquipmentLine(it)) return false;
  const label = commercialLabel(it);
  if (/\breparaci[oó]n\b/i.test(label)) return true;
  return Boolean(catalog && repairNameFromLabel(label, catalog.reparacionNombres));
}

function repairDescription(it: LineItem, catalog?: AsicPdfFilenameCatalog): string {
  const named = String(it.reparacionNombre ?? "").trim();
  if (named) return named;
  const label = commercialLabel(it);
  const afterWord = label.match(/\breparaci[oó]n\b\s*[-:]?\s*(.+)$/i);
  if (afterWord?.[1]?.trim()) return afterWord[1].trim();
  const fromCatalog = catalog ? repairNameFromLabel(label, catalog.reparacionNombres) : null;
  return fromCatalog || label;
}

function machineFromLine(
  it: LineItem,
  catalog?: AsicPdfFilenameCatalog
): { brand: string; model: string } | null {
  if (it.marcaEquipo || it.modeloEquipo) {
    return {
      brand: underscoreToken(it.marcaEquipo || ""),
      model: underscoreToken(it.modeloEquipo || ""),
    };
  }
  const label = commercialLabel(it);
  const namedRepair =
    String(it.reparacionNombre ?? "").trim() ||
    (catalog ? repairNameFromLabel(label, catalog.reparacionNombres) : null);
  if (
    !it.marcaEquipo &&
    !it.modeloEquipo &&
    namedRepair &&
    foldLabel(label) === foldLabel(namedRepair)
  ) {
    return null;
  }
  const wordSplit = label.match(/^(.*?)\s+reparaci[oó]n\b/i);
  const machineSource = wordSplit?.[1]?.trim() || label;
  const parts = dashParts(machineSource);
  const descFold = foldLabel(repairDescription(it, catalog));
  const usable = parts.filter((part) => {
    const folded = foldLabel(part);
    return folded !== descFold && folded !== "reparacion";
  });
  if (usable.length >= 2) {
    return { brand: underscoreToken(usable[0] || ""), model: underscoreToken(usable[1] || "") };
  }
  if (!wordSplit && parts.length >= 3 && !isRepairLine(it, catalog)) {
    return { brand: underscoreToken(parts[0] || ""), model: underscoreToken(parts[1] || "") };
  }
  const words = machineSource.split(/\s+/).filter(Boolean);
  if (wordSplit && words.length >= 2) {
    return {
      brand: underscoreToken(words[0] || ""),
      model: underscoreToken(words.slice(1).join(" ")),
    };
  }
  if (catalog) {
    const folded = foldLabel(label);
    let best: { brand: string; model: string; score: number } | null = null;
    for (const eq of catalog.equipos) {
      const marca = foldLabel(eq.marcaEquipo);
      const modelo = foldLabel(eq.modelo);
      if (!marca || !modelo) continue;
      if (!folded.includes(marca) || !folded.includes(modelo)) continue;
      const score = marca.length + modelo.length;
      if (!best || score > best.score) {
        best = { brand: underscoreToken(eq.marcaEquipo), model: underscoreToken(eq.modelo), score };
      }
    }
    if (best) return { brand: best.brand, model: best.model };
  }
  return null;
}

/**
 * Cuerpo del archivo de una reparación:
 * `BITMAIN_S21_REPARACION_HASHBOARD`
 * Varias reparaciones del mismo equipo se suman después de REPARACION.
 */
function asicRepairPdfBody(
  items: LineItem[] | null | undefined,
  productItems: LineItem[] | null | undefined,
  catalog?: AsicPdfFilenameCatalog
): string {
  const lines = [...(items ?? []), ...(productItems ?? [])];
  const repairs = lines.filter((it) => isRepairLine(it, catalog));
  if (repairs.length === 0) return "";

  const fallback =
    lines
      .filter((it) => !isRepairLine(it, catalog))
      .map((it) => machineFromLine(it, catalog))
      .find((machine) => machine && (machine.brand || machine.model)) ?? { brand: "", model: "" };

  const groups = new Map<string, { brand: string; model: string; descs: string[] }>();
  for (const it of repairs) {
    const own = machineFromLine(it, catalog);
    const brand = own?.brand || fallback.brand;
    const model = own?.model || fallback.model;
    let desc = underscoreToken(repairDescription(it, catalog)).replace(/^REPARACION_/, "");
    if (desc === "REPARACION") desc = "";
    const key = `${brand}|${model}`;
    const group = groups.get(key) ?? { brand, model, descs: [] };
    if (desc && !group.descs.includes(desc)) group.descs.push(desc);
    groups.set(key, group);
  }

  const chunks: string[] = [];
  for (const group of groups.values()) {
    const bits = [group.brand, group.model, "REPARACION", ...group.descs].filter(Boolean);
    if (bits.length) chunks.push(bits.join("_"));
  }
  return chunks.join("_");
}

/**
 * Nombre de archivo al guardar PDF ASIC.
 * Reparación: `HRS_GROUP_F100353_IRIGOYEN_MARTIN_BITMAIN_S21_REPARACION_HASHBOARD.pdf`
 * Recibos de billing: `HRS_GROUP_RC001161_PIROTTO_PABLO_BITMAIN_S21_FUENTE_DE_PODER_PSU.pdf`
 * Resto: `HRS GROUP S.A - COMPROBANTE PAGO - BITMAIN S21 235 THS - F100324 - GUBBA GONZALEZ IGNACIO.pdf`
 */
export function buildAsicComprobantePdfFilename(opts: {
  number: string;
  clientName: string;
  type: ComprobanteType;
  items?: LineItem[] | null;
  /** Ítems de la factura abonada, cuando el recibo solo guarda la línea de pago. */
  productItems?: LineItem[] | null;
  documentContext?: InvoiceDocumentContext;
  catalog?: AsicPdfFilenameCatalog;
}): string {
  if (opts.documentContext !== "garantia-ande") {
    const repairBody = asicRepairPdfBody(opts.items, opts.productItems, opts.catalog);
    if (repairBody) {
      const number = underscoreToken(opts.number) || "SIN_NUMERO";
      const client = receiptClientToken(opts.clientName);
      return `${[ASIC_RECEIPT_PDF_PREFIX, number, client, repairBody].join("_")}.pdf`;
    }
  }

  if (isAsicBillingRecibo(opts.type, opts.documentContext)) {
    const number = underscoreToken(opts.number) || "SIN_NUMERO";
    const client = receiptClientToken(opts.clientName);
    const item = asicReciboPdfItemToken(opts.items) || asicReciboPdfItemToken(opts.productItems);
    const parts = [ASIC_RECEIPT_PDF_PREFIX, number, client];
    if (item) parts.push(item);
    return `${parts.join("_")}.pdf`;
  }

  const docType = asicPdfDocumentTypeLabel(opts.type, {
    documentContext: opts.documentContext,
    items: opts.items,
  });
  const equipment = asicPdfEquipmentLabel(opts.items);
  const number = filenameSegment(opts.number, "SIN-NUMERO");
  const client = filenameSegment(opts.clientName, "CLIENTE");

  const parts = [ASIC_PDF_COMPANY, docType];
  if (equipment) parts.push(equipment);
  parts.push(number, client);

  return `${parts.join(" - ")}.pdf`;
}

let repairCatalogCache: { at: number; catalog: AsicPdfFilenameCatalog } | null = null;

async function loadAsicPdfFilenameCatalog(): Promise<AsicPdfFilenameCatalog> {
  const fresh = repairCatalogCache && Date.now() - repairCatalogCache.at < 60_000;
  if (fresh && repairCatalogCache) return repairCatalogCache.catalog;
  const { getEquipos, getReparacionTipos } = await import("./api");
  const [equiposRes, reparacionesRes] = await Promise.all([getEquipos(), getReparacionTipos()]);
  const catalog: AsicPdfFilenameCatalog = {
    reparacionNombres: (reparacionesRes.items ?? []).map((row) => String(row.nombre ?? "").trim()).filter(Boolean),
    equipos: (equiposRes.items ?? []).map((row) => ({
      marcaEquipo: String(row.marcaEquipo ?? "").trim(),
      modelo: String(row.modelo ?? "").trim(),
    })),
  };
  repairCatalogCache = { at: Date.now(), catalog };
  return catalog;
}

/** Igual que el nombre síncrono, pero reconoce reparaciones guardadas solo como texto de catálogo. */
export async function buildAsicComprobantePdfFilenameResolved(opts: {
  number: string;
  clientName: string;
  type: ComprobanteType;
  items?: LineItem[] | null;
  productItems?: LineItem[] | null;
  documentContext?: InvoiceDocumentContext;
}): Promise<string> {
  if (opts.documentContext === "garantia-ande") return buildAsicComprobantePdfFilename(opts);
  try {
    const catalog = await loadAsicPdfFilenameCatalog();
    return buildAsicComprobantePdfFilename({ ...opts, catalog });
  } catch {
    return buildAsicComprobantePdfFilename(opts);
  }
}
