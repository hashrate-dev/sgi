import { useEffect, useMemo, useRef } from "react";
import Chart from "chart.js/auto";
import type { Chart as ChartInstance } from "chart.js";
import type { ContabilidadGasto, HostingFxOperation, HostingInvoiceTransferCommissionRow } from "../lib/api";
import { formatCurrency, formatSignedCurrency } from "../lib/formatCurrency";
import type { InvoiceMonthNetRow } from "../lib/monitorTripleIngresoKpi";
import { buildMonitorCascadaSnapshot } from "../lib/monitorResultadoMensual";

const IN = "#15803d";
const OUT = "#dc2626";
const TOTAL = "#2563eb";
const FX = "#0f766e";

type Bar = { label: string; lo: number; hi: number; delta: number; color: string };

function pushStep(bars: Bar[], cursor: number, label: string, delta: number, color: string): number {
  const next = cursor + delta;
  bars.push({ label, lo: Math.min(cursor, next), hi: Math.max(cursor, next), delta, color });
  return next;
}

function pct(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
}

type Props = {
  year: number;
  gastosItems: ContabilidadGasto[];
  operations: HostingFxOperation[] | null | undefined;
  hostingInvoices: InvoiceMonthNetRow[] | null | undefined;
  asicInvoices: InvoiceMonthNetRow[] | null | undefined;
  hostingSupplierNumbers?: string[];
  hostingCostItems?: ContabilidadGasto[];
  transferCommissionInvoices?: HostingInvoiceTransferCommissionRow[];
  mesYm?: string | null;
};

/**
 * Cascada del año con los mismos importes que el resultado mensual.
 * No inventa caja, kWh, MRR ni presupuesto: si el margen bruto no es positivo, el punto de equilibrio no se calcula.
 */
export function MonitorCascadaFinanciera({
  year,
  gastosItems,
  operations,
  hostingInvoices,
  asicInvoices,
  hostingSupplierNumbers,
  hostingCostItems,
  transferCommissionInvoices,
  mesYm,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<ChartInstance | null>(null);

  const snap = useMemo(
    () =>
      buildMonitorCascadaSnapshot(
        year,
        gastosItems,
        operations,
        hostingInvoices,
        asicInvoices,
        hostingSupplierNumbers,
        hostingCostItems,
        transferCommissionInvoices,
        mesYm
      ),
    [year, gastosItems, operations, hostingInvoices, asicInvoices, hostingSupplierNumbers, hostingCostItems, transferCommissionInvoices, mesYm]
  );

  const bars = useMemo(() => {
    const out: Bar[] = [];
    let cursor = 0;
    cursor = pushStep(out, cursor, "Cobros hosting", snap.hosting, IN);
    cursor = pushStep(out, cursor, "Cobros ASIC", snap.asic, "#65a30d");
    cursor = pushStep(out, cursor, "Costo hosting", -snap.costosHosting, OUT);
    cursor = pushStep(out, cursor, "Costo ASIC", -snap.costosAsic, "#b91c1c");
    cursor = pushStep(out, cursor, "Ganancia por cambio", snap.cambio, snap.cambio >= 0 ? FX : OUT);
    cursor = pushStep(out, cursor, "Gastos de estructura", -snap.gastos, "#9f1239");
    out.push({
      label: "Resultado",
      lo: Math.min(0, cursor),
      hi: Math.max(0, cursor),
      delta: cursor,
      color: TOTAL,
    });
    return out;
  }, [snap]);

  const chartKey = bars.map((b) => `${b.label}:${b.delta.toFixed(2)}`).join("|");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();
    chartRef.current = null;
    const ctx = canvas.getContext("2d");
    if (!ctx || snap.nMonths === 0) return;

    chartRef.current = new Chart(ctx, {
      type: "bar",
      data: {
        labels: bars.map((b) => b.label),
        datasets: [
          {
            label: "USD",
            data: bars.map((b) => [b.lo, b.hi]),
            backgroundColor: bars.map((b) => b.color),
            borderSkipped: false,
            borderRadius: 4,
            maxBarThickness: 46,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label(item) {
                const b = bars[item.dataIndex];
                if (!b) return "";
                return formatSignedCurrency(b.delta, b.delta >= 0 ? "in" : "out");
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxRotation: 0, minRotation: 0, font: { size: 11 }, color: "#64748b" },
          },
          y: {
            ticks: {
              font: { size: 11 },
              color: "#64748b",
              callback(value) {
                const n = Number(value);
                if (!Number.isFinite(n)) return String(value);
                if (Math.abs(n) >= 1000) return `${Math.round(n / 1000)}k`;
                return String(Math.round(n));
              },
            },
            grid: { color: "rgba(148, 163, 184, 0.22)" },
            border: { display: false },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [chartKey, bars, snap.nMonths]);

  const lines = [
    { name: "Hosting", cobros: snap.hosting, costo: snap.costosHosting, margen: snap.margenHosting, margenPct: snap.margenHostingPct },
    { name: "ASIC", cobros: snap.asic, costo: snap.costosAsic, margen: snap.margenAsic, margenPct: snap.margenAsicPct },
  ];

  return (
    <div className="reportes-dash monitor-financiero-dash">
      <aside className="reportes-dash__kpis">
        <div className="reportes-dash__kpi-head">
          <h3 className="reportes-dash__kpi-title mb-0">Cómo se arma el resultado</h3>
        </div>
        <p className="text-muted small mb-2" style={{ fontSize: "0.75rem", lineHeight: 1.4 }}>
          {snap.rangeLabel}. {snap.nMonths} {snap.nMonths === 1 ? "mes cerrado" : "meses cerrados"}. Los costos de hosting y ASIC salen de las facturas; la estructura es el resto del presupuesto.
        </p>
        <table className="table table-sm mb-2" style={{ fontSize: "0.78rem" }}>
          <thead>
            <tr>
              <th>Línea</th>
              <th className="text-end">Cobros</th>
              <th className="text-end">Margen</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((row) => (
              <tr key={row.name}>
                <td>{row.name}</td>
                <td className="text-end">{formatCurrency(row.cobros)}</td>
                <td className="text-end">
                  {formatSignedCurrency(row.margen, "pnl")}
                  <span className="text-muted"> {pct(row.margenPct)}</span>
                </td>
              </tr>
            ))}
            <tr>
              <td>Cambio</td>
              <td className="text-end text-muted">—</td>
              <td className="text-end">{formatSignedCurrency(snap.cambio, "pnl")}</td>
            </tr>
          </tbody>
        </table>
        <div className="reportes-dash__kpi-main" style={{ color: snap.resultado >= 0 ? IN : OUT, fontSize: "1.35rem" }}>
          {formatSignedCurrency(snap.resultado, "pnl")}
        </div>
        <p className="small mb-1">
          Margen bruto sobre cobros: <strong>{pct(snap.margenBrutoPct)}</strong>
        </p>
        {snap.breakevenCobrosMensual != null && snap.cobrosPromedio != null ? (
          <p className="small mb-0" style={{ lineHeight: 1.4 }}>
            Con este margen, la estructura pide unos <strong>{formatCurrency(snap.breakevenCobrosMensual)}</strong> de cobros por mes.
            El promedio de cobros de estos meses es <strong>{formatCurrency(snap.cobrosPromedio)}</strong>.
          </p>
        ) : (
          <p className="small text-muted mb-0">
            El punto de equilibrio no se calcula: el margen bruto del período no es positivo.
          </p>
        )}
      </aside>
      <div className="reportes-dash__chart">
        <p className="reportes-dash__chart-title">Cascada del resultado ({snap.rangeLabel})</p>
        <div className="reportes-dash__canvas-wrap monitor-financiero-dash__canvas monitor-financiero-dash__canvas--combo">
          <canvas ref={canvasRef} role="img" aria-label="Cascada del resultado del año en USD" />
        </div>
      </div>
    </div>
  );
}
