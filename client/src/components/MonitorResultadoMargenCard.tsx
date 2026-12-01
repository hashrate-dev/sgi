import { useEffect, useMemo, useRef } from "react";
import Chart from "chart.js/auto";
import type { Chart as ChartInstance } from "chart.js";
import type { ContabilidadGasto, HostingFxOperation, HostingInvoiceTransferCommissionRow } from "../lib/api";
import {
  barFillOpacityForMonthFilter,
  chartMonthDataIndex,
  withAlphaHex,
} from "../lib/chartMonthBarHighlight";
import { formatCurrency, formatCurrencyNumber, formatSignedCurrency } from "../lib/formatCurrency";
import type { InvoiceMonthNetRow } from "../lib/monitorTripleIngresoKpi";
import {
  buildMonitorResultadoYearSeries,
  computeMonitorResultadoKpi,
} from "../lib/monitorResultadoMensual";
import { includedMonthEndIndex } from "../lib/monitorClosedMonths";
import type { PresupuestoFilterControl } from "./MonitorGastosMensualCard";

const ACCENT_POS = "#15803d";
const ACCENT_NEG = "#dc2626";
const ACCENT_MARGEN = "#2563eb";
const ACCENT_PROMEDIO = "#78716c";

function usdAxis(values: number[], padRatio = 0.12): { yMin: number; yMax: number } {
  const minR = Math.min(...values, 0);
  const maxR = Math.max(...values, 0);
  const pad = Math.max(Math.abs(minR), Math.abs(maxR), 500) * padRatio;
  const yMin = minR < 0 ? minR - pad : 0;
  const yMax = Math.max(maxR + pad, pad);
  return { yMin, yMax };
}

function barGradientResultado(
  ctx: CanvasRenderingContext2D,
  chartArea: { top: number; bottom: number } | undefined,
  value: number,
  opacity: number
) {
  const bottom = chartArea?.bottom ?? 300;
  const top = chartArea?.top ?? 0;
  const g = ctx.createLinearGradient(0, value >= 0 ? bottom : top, 0, value >= 0 ? top : bottom);
  const light = value >= 0 ? "#86efac" : "#fca5a5";
  const dark = value >= 0 ? ACCENT_POS : ACCENT_NEG;
  g.addColorStop(0, withAlphaHex(light, opacity));
  g.addColorStop(1, withAlphaHex(dark, opacity));
  return g;
}

function formatMargenPct(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(1)}%`;
}

function ResultadoKpiTrend({ pct }: { pct: number | null }) {
  if (pct == null || !Number.isFinite(pct)) {
    return (
      <div className="reportes-dash__kpi-trend reportes-dash__kpi-trend--flat">
        <span>vs. mes anterior: —</span>
      </div>
    );
  }
  const up = pct > 0.5;
  const down = pct < -0.5;
  const cls = up ? "reportes-dash__kpi-trend--up" : down ? "reportes-dash__kpi-trend--down" : "reportes-dash__kpi-trend--flat";
  const arrow = up ? "↑" : down ? "↓" : "→";
  return (
    <div className={`reportes-dash__kpi-trend ${cls}`}>
      <span aria-hidden>{arrow}</span>
      <span>
        {pct >= 0 ? "+" : ""}
        {pct.toFixed(1)}% vs. mes anterior
      </span>
    </div>
  );
}

export type MonitorResultadoMargenCardProps = {
  gastosItems: ContabilidadGasto[];
  operations: HostingFxOperation[] | null | undefined;
  hostingInvoices: InvoiceMonthNetRow[] | null | undefined;
  asicInvoices: InvoiceMonthNetRow[] | null | undefined;
  hostingSupplierNumbers?: string[];
  hostingCostItems?: ContabilidadGasto[];
  transferCommissionInvoices?: HostingInvoiceTransferCommissionRow[];
  presupuestoFilter: PresupuestoFilterControl;
};

/**
 * Resultado mensual (cobros − costos ASIC − costos hosting − gastos + ganancia de cambio) + margen %.
 */
export function MonitorResultadoMargenCard({
  gastosItems,
  operations,
  hostingInvoices,
  asicInvoices,
  hostingSupplierNumbers,
  hostingCostItems,
  transferCommissionInvoices,
  presupuestoFilter,
}: MonitorResultadoMargenCardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<ChartInstance | null>(null);

  const year = presupuestoFilter.year;
  const mesYm = presupuestoFilter.mesYm;

  const chartYearSeries = useMemo(
    () =>
      buildMonitorResultadoYearSeries(
        year,
        gastosItems,
        operations,
        hostingInvoices,
        asicInvoices,
        hostingSupplierNumbers,
        hostingCostItems,
        transferCommissionInvoices
      ),
    [year, gastosItems, operations, hostingInvoices, asicInvoices, hostingSupplierNumbers, hostingCostItems, transferCommissionInvoices]
  );

  const kpi = useMemo(
    () => computeMonitorResultadoKpi(year, mesYm, chartYearSeries),
    [year, mesYm, chartYearSeries]
  );

  const plotted = useMemo(() => {
    const movement = chartYearSeries.map(
      (m) => m.ingresos > 0.0005 || m.gastos > 0.0005 || m.costosAsic > 0.0005 || m.costosHosting > 0.0005 || Math.abs(m.cambioUsd) > 0.0005
    );
    const end = includedMonthEndIndex(year, movement);
    return end < 0 ? [] : chartYearSeries.slice(0, end + 1);
  }, [chartYearSeries, year]);

  const highlightMonthIndex = chartMonthDataIndex(mesYm, year);
  const chartDataKey = `${year}|${mesYm ?? ""}|${plotted.map((m) => m.resultadoUsd).join(",")}`;

  const chartInsights = useMemo(() => {
    let best = plotted[0];
    let worst = plotted[0];
    for (const m of plotted) {
      if (m.resultadoUsd > (best?.resultadoUsd ?? -Infinity)) best = m;
      if (m.resultadoUsd < (worst?.resultadoUsd ?? Infinity)) worst = m;
    }
    const avgResultado = plotted.length > 0 ? plotted.reduce((s, m) => s + m.resultadoUsd, 0) / plotted.length : null;
    const withIngreso = plotted.filter((m) => m.ingresos > 0.005 && m.margenPct != null);
    const avgMargen =
      withIngreso.length > 0
        ? withIngreso.reduce((s, m) => s + (m.margenPct ?? 0), 0) / withIngreso.length
        : null;
    return { best, worst, avgResultado, avgMargen, nMovement: plotted.length };
  }, [plotted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const labels = plotted.map((m) => m.label);
    const resultados = plotted.map((m) => m.resultadoUsd);
    let acc = 0;
    const acumulado = resultados.map((v) => {
      acc += v;
      return acc;
    });
    const hi = highlightMonthIndex;
    const avgResultado = chartInsights.avgResultado;

    const usdForScale =
      avgResultado != null && Number.isFinite(avgResultado) ? [...resultados, ...acumulado, avgResultado] : [...resultados, ...acumulado];
    const { yMin, yMax } = usdAxis(usdForScale);

    const promedioLine =
      avgResultado != null && Number.isFinite(avgResultado)
        ? Array.from({ length: labels.length }, () => avgResultado)
        : null;

    chartRef.current?.destroy();
    chartRef.current = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            type: "bar",
            label: "Resultado neto (USD)",
            data: resultados,
            yAxisID: "y",
            maxBarThickness: 40,
            borderSkipped: false,
            borderRadius: 4,
            order: 1,
            backgroundColor(ctx: { dataIndex: number; chart: ChartInstance }) {
              const v = Number(resultados[ctx.dataIndex] ?? 0);
              if (Math.abs(v) <= 0.005) return withAlphaHex("#94a3b8", 0.25);
              const op = barFillOpacityForMonthFilter(ctx.dataIndex, hi);
              return barGradientResultado(ctx.chart.ctx, ctx.chart.chartArea, v, op);
            },
          },
          ...(promedioLine
            ? [
                {
                  type: "line" as const,
                  label: "Promedio mensual (USD)",
                  data: promedioLine,
                  yAxisID: "y",
                  borderColor: ACCENT_PROMEDIO,
                  borderWidth: 2,
                  borderDash: [7, 5],
                  tension: 0,
                  pointRadius: 0,
                  pointHoverRadius: 0,
                  fill: false,
                  order: 8,
                },
              ]
            : []),
          {
            type: "line",
            label: "Resultado acumulado (USD)",
            data: acumulado,
            borderColor: ACCENT_MARGEN,
            borderWidth: 2.5,
            tension: 0.25,
            pointRadius: 3,
            pointHoverRadius: 5,
            pointBackgroundColor: "#ffffff",
            pointBorderColor: ACCENT_MARGEN,
            pointBorderWidth: 2,
            fill: false,
            order: 10,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: "index" },
        datasets: {
          bar: { categoryPercentage: 0.72, barPercentage: 0.9 },
        },
        plugins: {
          legend: {
            display: true,
            position: "top",
            align: "start",
            labels: {
              boxWidth: 10,
              boxHeight: 10,
              font: { size: 10 },
              padding: 14,
              generateLabels(chart: ChartInstance) {
                return chart.data.datasets.map((ds, i) => {
                  const isAcum = String(ds.label ?? "").includes("acumulado");
                  const isPromedio = String(ds.label ?? "").includes("Promedio");
                  return {
                    text: String(ds.label ?? ""),
                    fillStyle: isAcum ? ACCENT_MARGEN : isPromedio ? ACCENT_PROMEDIO : ACCENT_POS,
                    strokeStyle: isAcum ? ACCENT_MARGEN : isPromedio ? ACCENT_PROMEDIO : ACCENT_POS,
                    lineWidth: isAcum || isPromedio ? 2 : 0,
                    lineDash: isPromedio ? [7, 5] : [],
                    hidden: !chart.isDatasetVisible(i),
                    datasetIndex: i,
                    pointStyle: isAcum || isPromedio ? "line" : "rect",
                  };
                });
              },
            },
          },
          tooltip: {
            callbacks: {
              title(items) {
                const item = items[0];
                if (!item) return "";
                const i = item.dataIndex;
                const row = plotted[i];
                return row ? `${row.label} · ${row.ym}` : "";
              },
              beforeBody(items) {
                const i = items[0]?.dataIndex;
                if (i == null) return [];
                const row = plotted[i];
                if (!row) return [];
                return [
                  `Ingresos (cobros): ${formatSignedCurrency(row.ingresos, "in")}`,
                  `Costos ASIC: ${formatSignedCurrency(row.costosAsic, "out")}`,
                  `Costos hosting: ${formatSignedCurrency(row.costosHosting, "out")}`,
                  `Ganancia por cambio: ${formatSignedCurrency(row.cambioUsd, "pnl")}`,
                  `Gastos (resto presupuesto): ${formatSignedCurrency(row.gastos, "out")}`,
                  `Margen sobre ingresos: ${formatMargenPct(row.margenPct)}`,
                ];
              },
              label(ctx) {
                const v = ctx.parsed.y;
                if (v == null || !Number.isFinite(v)) return "";
                if (ctx.dataset.label?.includes("acumulado")) {
                  return `Acumulado: ${formatCurrency(Number(v))}`;
                }
                if (ctx.dataset.label?.includes("Promedio")) {
                  return `Promedio mensual: ${formatCurrency(Number(v))}`;
                }
                return `Resultado: ${formatCurrency(Number(v))}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxRotation: 0, minRotation: 0, font: { size: 11, weight: 500 }, color: "#64748b" },
          },
          y: {
            position: "left",
            min: yMin,
            max: yMax,
            title: {
              display: true,
              text: "USD",
              font: { size: 10, weight: 600 },
              color: "#64748b",
            },
            ticks: {
              font: { size: 11 },
              color: "#64748b",
              callback(value) {
                const n = Number(value);
                if (!Number.isFinite(n)) return String(value);
                if (Math.abs(n) >= 1000) return `${formatCurrencyNumber(n / 1000)}k`;
                return formatCurrencyNumber(n);
              },
            },
            grid: {
              color: (ctx) => (ctx.tick.value === 0 ? "rgba(15, 23, 42, 0.4)" : "rgba(148, 163, 184, 0.18)"),
              lineWidth: (ctx) => (ctx.tick.value === 0 ? 2 : 1),
            },
            border: { display: false },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [chartDataKey, plotted, highlightMonthIndex, chartInsights.avgResultado]);

  const resultadoColor = kpi.resultadoUsd >= 0 ? ACCENT_POS : ACCENT_NEG;
  const margenColor =
    kpi.margenPct != null && kpi.margenPct >= 0 ? ACCENT_POS : kpi.margenPct != null ? ACCENT_NEG : "#64748b";

  return (
    <div className="reportes-dash monitor-financiero-dash">
      <aside className="reportes-dash__kpis">
        <div className="reportes-dash__kpi-head align-items-start flex-column flex-sm-row gap-2">
          <h3 className="reportes-dash__kpi-title mb-0">Resultado y margen</h3>
        </div>
        <div
          className="rounded-2 px-2 py-2 mb-2"
          style={{ background: "rgba(37, 99, 235, 0.05)", border: "1px solid rgba(226, 232, 240, 0.95)" }}
        >
          <div className="mf-kpi-line">
            <span className="mf-kpi-line__lab text-muted">Ingresos (cobros)</span>
            <span className="mf-kpi-line__amt fw-bold" style={{ color: "#2563eb" }}>
              {formatSignedCurrency(kpi.ingresos, "in")}
            </span>
          </div>
          <div className="mf-kpi-line">
            <span className="mf-kpi-line__lab text-muted">Costos ASIC</span>
            <span className="mf-kpi-line__amt fw-bold" style={{ color: ACCENT_NEG }}>
              {formatSignedCurrency(kpi.costosAsic, "out")}
            </span>
          </div>
          <div className="mf-kpi-line">
            <span className="mf-kpi-line__lab text-muted">Costos hosting</span>
            <span className="mf-kpi-line__amt fw-bold" style={{ color: ACCENT_NEG }}>
              {formatSignedCurrency(kpi.costosHosting, "out")}
            </span>
          </div>
          <div className="mf-kpi-line">
            <span className="mf-kpi-line__lab text-muted">Ganancia por cambio</span>
            <span className="mf-kpi-line__amt fw-bold" style={{ color: kpi.cambioUsd < 0 ? ACCENT_NEG : ACCENT_POS }}>
              {formatSignedCurrency(kpi.cambioUsd, "pnl")}
            </span>
          </div>
          <div className="mf-kpi-line">
            <span className="mf-kpi-line__lab text-muted">Gastos (resto presupuesto)</span>
            <span className="mf-kpi-line__amt fw-bold" style={{ color: ACCENT_NEG }}>
              {formatSignedCurrency(kpi.gastos, "out")}
            </span>
          </div>
        </div>
        <div>
          <div className="reportes-dash__kpi-main" style={{ color: resultadoColor }}>
            {formatSignedCurrency(kpi.resultadoUsd, "pnl")}
          </div>
          <ResultadoKpiTrend pct={kpi.pctVsPrevResultado} />
        </div>
        <div className="reportes-dash__kpi-row">
          <div>
            <p className="reportes-dash__kpi-cell-label">Margen sobre ingresos</p>
            <p className="reportes-dash__kpi-cell-value" style={{ color: margenColor }}>
              {formatMargenPct(kpi.margenPct)}
            </p>
          </div>
          <div>
            <p className="reportes-dash__kpi-cell-label">
              {kpi.singleMonthMode ? "Mes seleccionado" : "Meses con superávit"}
            </p>
            <p className="reportes-dash__kpi-cell-value">
              {kpi.singleMonthMode
                ? kpi.rangeTitle || "—"
                : kpi.nMonthsWithData > 0
                  ? `${kpi.nMonthsPositive} / ${kpi.closedMonths}`
                  : "—"}
            </p>
          </div>
        </div>
        <div className="reportes-dash__kpi-foot">
          <span className="reportes-dash__kpi-foot-meses">
            <strong>{kpi.nMonthsWithData}</strong>
            <span className="reportes-dash__kpi-foot-meses-label">
              {" "}
              {kpi.singleMonthMode ? "mes filtrado" : "meses con movimiento"}
            </span>
          </span>
          <i
            className="bi bi-pie-chart reportes-dash__kpi-foot-calendar"
            aria-hidden
            title="Meses con ingresos o gastos en el año"
          />
        </div>
      </aside>

      <div className="reportes-dash__chart">
        <p className="reportes-dash__chart-title">
          Resultado mensual y acumulado ({kpi.chartRangeTitle})
        </p>
        <div
          className="d-flex flex-wrap gap-2 mb-2"
          style={{ fontSize: "0.72rem" }}
          aria-label="Resumen del gráfico"
        >
          {chartInsights.best && Math.abs(chartInsights.best.resultadoUsd) > 0.005 ? (
            <span
              className="badge rounded-pill fw-normal"
              style={{ background: "rgba(21, 128, 61, 0.12)", color: ACCENT_POS }}
            >
              Mejor: {chartInsights.best.label} {formatCurrency(chartInsights.best.resultadoUsd)}
            </span>
          ) : null}
          {chartInsights.worst && Math.abs(chartInsights.worst.resultadoUsd) > 0.005 ? (
            <span
              className="badge rounded-pill fw-normal"
              style={{ background: "rgba(220, 38, 38, 0.1)", color: ACCENT_NEG }}
            >
              Peor: {chartInsights.worst.label} {formatCurrency(chartInsights.worst.resultadoUsd)}
            </span>
          ) : null}
          {chartInsights.avgResultado != null ? (
            <span
              className="badge rounded-pill fw-normal"
              style={{ background: "rgba(120, 113, 108, 0.15)", color: ACCENT_PROMEDIO }}
            >
              Promedio mensual: {formatCurrency(chartInsights.avgResultado)}
              {chartInsights.nMovement > 0 ? ` (${chartInsights.nMovement} meses)` : ""}
            </span>
          ) : null}
          {chartInsights.avgMargen != null ? (
            <span
              className="badge rounded-pill fw-normal"
              style={{ background: "rgba(37, 99, 235, 0.1)", color: ACCENT_MARGEN }}
            >
              Margen prom. (meses con cobros): {formatMargenPct(chartInsights.avgMargen)}
            </span>
          ) : null}
        </div>
        <p className="text-muted small mb-2 mb-0" style={{ fontSize: "0.7rem", lineHeight: 1.35 }}>
          Barras = resultado neto (cobros − costos ASIC − costos hosting + ganancia de cambio − gastos del resto).
          El costo ASIC sale del margen cargado en cada operación. El costo hosting es lo cobrado de las
          facturas de ese mes menos el margen cargado: es lo que se paga a Digital Assets y Blunode. Esos
          proveedores no se vuelven a restar en gastos. Línea gris = promedio mensual del resultado.
          Línea azul = margen % sobre ingresos cobrados.
        </p>
        <div className="reportes-dash__canvas-wrap monitor-financiero-dash__canvas monitor-financiero-dash__canvas--resultado">
          <canvas
            ref={canvasRef}
            aria-label="Resultado mensual en USD y resultado acumulado, mismo eje"
            role="img"
          />
        </div>
      </div>
    </div>
  );
}
