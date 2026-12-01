import type { ContabilidadGasto, HostingFxOperation, HostingInvoiceTransferCommissionRow } from "./api";
import { monthlyTripleIngresosArrays, type InvoiceMonthNetRow } from "./monitorTripleIngresoKpi";
import { isHostingMarginSupplierGasto } from "./hostingMargenCost";
import { includedMonthEndIndex } from "./monitorClosedMonths";

const EPS = 0.0005;

export type MonitorResultadoMonth = {
  ym: string;
  label: string;
  ingresos: number;
  costosAsic: number;
  costosHosting: number;
  cambioUsd: number;
  gastos: number;
  resultadoUsd: number;
  margenPct: number | null;
};

export type MonitorResultadoKpi = {
  ingresos: number;
  costosAsic: number;
  costosHosting: number;
  cambioUsd: number;
  gastos: number;
  resultadoUsd: number;
  margenPct: number | null;
  pctVsPrevResultado: number | null;
  singleMonthMode: boolean;
  rangeTitle: string;
  nMonthsPositive: number;
  nMonthsWithData: number;
  /** Meses del promedio y de “vs. mes anterior” (sin el mes abierto si todavía está en cero). */
  closedMonths: number;
  chartRangeTitle: string;
};

function chartMonthKeys(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
}

function formatMonthAxisEs(ym: string): string {
  const t = ym.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(t)) return ym;
  const [ys, ms] = t.split("-");
  const y = Number.parseInt(ys, 10);
  const m = Number.parseInt(ms, 10);
  const d = new Date(y, m - 1, 1);
  if (Number.isNaN(d.getTime())) return ym;
  const raw = d.toLocaleDateString("es-UY", { month: "short" });
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : ym;
}

function formatMonthShortEs(ym: string): string {
  const t = ym.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(t)) return ym;
  const [ys, ms] = t.split("-");
  const y = Number.parseInt(ys, 10);
  const m = Number.parseInt(ms, 10);
  const d = new Date(y, m - 1, 1);
  if (Number.isNaN(d.getTime())) return ym;
  const raw = d.toLocaleDateString("es-UY", { month: "short", year: "numeric" });
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : ym;
}

function prevCalendarMonthYm(ym: string): string | null {
  const t = ym.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(t)) return null;
  const [ys, ms] = t.split("-");
  const y = Number.parseInt(ys, 10);
  const m = Number.parseInt(ms, 10);
  const d = new Date(y, m - 2, 1);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Gastos por mes de presupuesto, sin Digital Assets ni Blunode (ese costo ya sale de las facturas de hosting). */
export function monthlyGastosPresupuesto12(
  items: ContabilidadGasto[] | null | undefined,
  year: number,
  hostingSupplierNumbers?: string[] | null
): number[] {
  const list = Array.isArray(items) ? items : [];
  const keys = chartMonthKeys(year);
  const totals = keys.map(() => 0);
  for (const g of list) {
    if (isHostingMarginSupplierGasto(g, hostingSupplierNumbers)) continue;
    const pm = String(g.presupuestoMes ?? "").trim().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(pm) || pm.slice(0, 4) !== String(year)) continue;
    const mi = keys.indexOf(pm);
    if (mi < 0) continue;
    totals[mi] += Number.isFinite(g.monto) ? g.monto : 0;
  }
  return totals;
}

/** Ingresos cobrados (Hosting + ASIC) por mes, índice 0 = enero. */
export function monthlyIngresosCombined12(
  operations: HostingFxOperation[] | null | undefined,
  hostingInvoices: InvoiceMonthNetRow[] | null | undefined,
  asicInvoices: InvoiceMonthNetRow[] | null | undefined,
  year: number
): number[] {
  return monthlyTripleIngresosArrays(operations, hostingInvoices, asicInvoices, year).combined;
}

export function buildMonitorResultadoYearSeries(
  year: number,
  gastosItems: ContabilidadGasto[] | null | undefined,
  operations: HostingFxOperation[] | null | undefined,
  hostingInvoices: InvoiceMonthNetRow[] | null | undefined,
  asicInvoices: InvoiceMonthNetRow[] | null | undefined,
  hostingSupplierNumbers?: string[] | null,
  hostingCostItems?: ContabilidadGasto[] | null,
  transferCommissionInvoices?: HostingInvoiceTransferCommissionRow[] | null
): MonitorResultadoMonth[] {
  const keys = chartMonthKeys(year);
  const { hosting, asic, cambio, asicCost, hostingCost } = monthlyTripleIngresosArrays(
    operations,
    hostingInvoices,
    asicInvoices,
    year,
    gastosItems,
    hostingSupplierNumbers,
    hostingCostItems,
    transferCommissionInvoices
  );
  const gastos = monthlyGastosPresupuesto12(gastosItems, year, hostingSupplierNumbers);
  const costosHosting = hostingCost;
  return keys.map((ym, i) => {
    const ing = (hosting[i] ?? 0) + (asic[i] ?? 0);
    const costAsic = asicCost[i] ?? 0;
    const costHost = costosHosting[i] ?? 0;
    const fx = cambio[i] ?? 0;
    const gas = gastos[i] ?? 0;
    const resultadoUsd = ing - costAsic - costHost + fx - gas;
    const margenPct = ing > EPS ? (resultadoUsd / ing) * 100 : null;
    return {
      ym,
      label: formatMonthAxisEs(ym),
      ingresos: ing,
      costosAsic: costAsic,
      costosHosting: costHost,
      cambioUsd: fx,
      gastos: gas,
      resultadoUsd,
      margenPct,
    };
  });
}

function monthMoved(m: MonitorResultadoMonth): boolean {
  return (
    m.ingresos > EPS ||
    m.gastos > EPS ||
    m.costosAsic > EPS ||
    m.costosHosting > EPS ||
    Math.abs(m.cambioUsd) > EPS
  );
}

export type MonitorCascadaSnapshot = {
  nMonths: number;
  rangeLabel: string;
  hosting: number;
  asic: number;
  costosHosting: number;
  costosAsic: number;
  margenHosting: number;
  margenAsic: number;
  cambio: number;
  gastos: number;
  resultado: number;
  margenHostingPct: number | null;
  margenAsicPct: number | null;
  margenBruto: number;
  margenBrutoPct: number | null;
  breakevenCobrosMensual: number | null;
  cobrosPromedio: number | null;
  gastosPromedio: number | null;
};

/** Totales del año sobre meses cerrados. El mes en curso entra solo si ya tiene movimiento. */
export function buildMonitorCascadaSnapshot(
  year: number,
  gastosItems: ContabilidadGasto[] | null | undefined,
  operations: HostingFxOperation[] | null | undefined,
  hostingInvoices: InvoiceMonthNetRow[] | null | undefined,
  asicInvoices: InvoiceMonthNetRow[] | null | undefined,
  hostingSupplierNumbers?: string[] | null,
  hostingCostItems?: ContabilidadGasto[] | null,
  transferCommissionInvoices?: HostingInvoiceTransferCommissionRow[] | null,
  mesYm?: string | null
): MonitorCascadaSnapshot {
  const months = buildMonitorResultadoYearSeries(
    year,
    gastosItems,
    operations,
    hostingInvoices,
    asicInvoices,
    hostingSupplierNumbers,
    hostingCostItems,
    transferCommissionInvoices
  );
  const econ = monthlyTripleIngresosArrays(
    operations,
    hostingInvoices,
    asicInvoices,
    year,
    gastosItems,
    hostingSupplierNumbers,
    hostingCostItems,
    transferCommissionInvoices
  );
  const end = includedMonthEndIndex(year, months.map(monthMoved));
  let from = 0;
  let n = end < 0 ? 0 : end + 1;
  const mk = String(mesYm ?? "").trim().slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(mk) && mk.startsWith(String(year))) {
    const idx = Number.parseInt(mk.slice(5, 7), 10) - 1;
    if (idx >= 0 && idx < 12) {
      from = idx;
      n = 1;
    }
  }
  const sumN = (a: number[]) => a.slice(from, from + n).reduce((s, x) => s + x, 0);
  const hosting = sumN(econ.hosting);
  const asic = sumN(econ.asic);
  const costosHosting = sumN(econ.hostingCost);
  const costosAsic = sumN(econ.asicCost);
  const margenHosting = sumN(econ.hostingMargin);
  const margenAsic = sumN(econ.asicMargin);
  const cambio = sumN(econ.cambio);
  const gastos = sumN(months.map((m) => m.gastos));
  const resultado = hosting + asic - costosHosting - costosAsic + cambio - gastos;
  const cobros = hosting + asic;
  const margenBruto = margenHosting + margenAsic + cambio;
  const rate = cobros > EPS ? margenBruto / cobros : null;
  const gastosPromedio = n > 0 ? gastos / n : null;
  const first = months[from];
  const last = n > 0 ? months[from + n - 1] : undefined;
  const rangeLabel =
    first && last ? (first.ym === last.ym ? `${first.label} ${year}` : `${first.label} – ${last.label} ${year}`) : String(year);
  return {
    nMonths: n,
    rangeLabel,
    hosting,
    asic,
    costosHosting,
    costosAsic,
    margenHosting,
    margenAsic,
    cambio,
    gastos,
    resultado,
    margenHostingPct: hosting > EPS ? (margenHosting / hosting) * 100 : null,
    margenAsicPct: asic > EPS ? (margenAsic / asic) * 100 : null,
    margenBruto,
    margenBrutoPct: cobros > EPS ? (margenBruto / cobros) * 100 : null,
    breakevenCobrosMensual:
      rate != null && rate > 0.001 && gastosPromedio != null && gastosPromedio > EPS ? gastosPromedio / rate : null,
    cobrosPromedio: n > 0 ? cobros / n : null,
    gastosPromedio,
  };
}

export function computeMonitorResultadoKpi(
  year: number,
  mesYm: string | null,
  months: MonitorResultadoMonth[]
): MonitorResultadoKpi {
  const chartRangeTitle = `${formatMonthAxisEs(months[0]?.ym ?? `${year}-01`)} – ${formatMonthAxisEs(months[11]?.ym ?? `${year}-12`)} · ${year}`;

  if (mesYm != null && mesYm !== "") {
    const row = months.find((m) => m.ym === mesYm.slice(0, 7));
    const ingresos = row?.ingresos ?? 0;
    const costosAsic = row?.costosAsic ?? 0;
    const costosHosting = row?.costosHosting ?? 0;
    const cambioUsd = row?.cambioUsd ?? 0;
    const gastos = row?.gastos ?? 0;
    const resultadoUsd = row?.resultadoUsd ?? 0;
    const margenPct = row?.margenPct ?? null;
    let pctVsPrevResultado: number | null = null;
    const prevYm = prevCalendarMonthYm(mesYm);
    if (prevYm) {
      const prev = months.find((m) => m.ym === prevYm);
      if (prev && Math.abs(prev.resultadoUsd) > EPS) {
        pctVsPrevResultado = ((resultadoUsd - prev.resultadoUsd) / Math.abs(prev.resultadoUsd)) * 100;
      }
    }
    return {
      ingresos,
      costosAsic,
      costosHosting,
      cambioUsd,
      gastos,
      resultadoUsd,
      margenPct,
      pctVsPrevResultado,
      singleMonthMode: true,
      rangeTitle: formatMonthShortEs(mesYm),
      nMonthsPositive: resultadoUsd > EPS ? 1 : 0,
      nMonthsWithData: ingresos > EPS || gastos > EPS || costosAsic > EPS || costosHosting > EPS || Math.abs(cambioUsd) > EPS ? 1 : 0,
      closedMonths: 1,
      chartRangeTitle,
    };
  }

  const end = includedMonthEndIndex(year, months.map(monthMoved));
  const closed = end < 0 ? 0 : end + 1;
  const considered = months.slice(0, closed);
  const ingresos = considered.reduce((s, m) => s + m.ingresos, 0);
  const costosAsic = considered.reduce((s, m) => s + m.costosAsic, 0);
  const costosHosting = considered.reduce((s, m) => s + m.costosHosting, 0);
  const cambioUsd = considered.reduce((s, m) => s + m.cambioUsd, 0);
  const gastos = considered.reduce((s, m) => s + m.gastos, 0);
  const resultadoUsd = considered.reduce((s, m) => s + m.resultadoUsd, 0);
  const margenPct = ingresos > EPS ? (resultadoUsd / ingresos) * 100 : null;
  const nMonthsPositive = considered.filter((m) => m.resultadoUsd > EPS).length;
  const nMonthsWithData = considered.filter(monthMoved).length;
  let pctVsPrevResultado: number | null = null;
  if (considered.length >= 2) {
    const last = considered[considered.length - 1]!.resultadoUsd;
    const prev = considered[considered.length - 2]!.resultadoUsd;
    if (Math.abs(prev) > EPS) pctVsPrevResultado = ((last - prev) / Math.abs(prev)) * 100;
  }
  const chartRangeTitleClosed =
    considered.length === 0
      ? String(year)
      : `${formatMonthAxisEs(considered[0]!.ym)} – ${formatMonthAxisEs(considered[considered.length - 1]!.ym)} · ${year}`;
  return {
    ingresos,
    costosAsic,
    costosHosting,
    cambioUsd,
    gastos,
    resultadoUsd,
    margenPct,
    pctVsPrevResultado,
    singleMonthMode: false,
    rangeTitle: "",
    nMonthsPositive,
    nMonthsWithData,
    closedMonths: closed,
    chartRangeTitle: chartRangeTitleClosed,
  };
}
