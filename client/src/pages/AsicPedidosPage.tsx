import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { AsicCotizadorCatalogSelect } from "../components/AsicCotizadorCatalogSelect";
import { BillingHostingClientPicker } from "../components/BillingHostingClientPicker";
import { HostingClientSelect, type HostingClientOption } from "../components/HostingClientSelect";
import { useAuth } from "../contexts/AuthContext";
import { createEquipo, getClients, getEquipos, getInvoiceById, getInvoices } from "../lib/api";
import {
  asicBillingDateToIso,
  matchAsicPedidoBilling,
  matchAsicPedidoGarantias,
  sameBillingParty,
  type AsicBillingDoc,
  type AsicPedidoBillingHit,
  type AsicPedidoGarantiaDoc,
} from "../lib/asicPedidoBillingLink";
import { canEditClientes } from "../lib/auth";
import { isClienteTiendaOnline } from "../lib/clientTienda";
import { defaultAsicShelfImageSrc, normalizeMarketplaceImageSrc, resolveShelfDisplayImageSrc } from "../lib/marketplaceAsicCatalog";
import { canUserAccessScreen } from "../lib/sgiNavigation";
import type { Client, EquipoASIC } from "../lib/types";
import {
  ASIC_COMPRA_FLOW_LABELS,
  ASIC_REPARACION_FLOW_LABELS,
  asicPedidoCantidadTotal,
  asicPedidoCobroPendiente,
  asicPedidoEtapaLabel,
  asicPedidoDiasAcumulados,
  asicPedidoFechaTicket,
  asicPedidoLineas,
  asicPedidoNumeroOperacion,
  asicPedidoPrecioCliente,
  asicPedidoMedioLabel,
  asicPedidoOrigenLabel,
  asicPedidoStageDetail,
  asicPedidoStageSummary,
  asicPedidoStageTitle,
  asicPedidoStagesFor,
  confirmAsicPedidoStage,
  createAsicPedido,
  createAsicPedidoCatalogo,
  deleteAsicPedido,
  formatAsicPedidoFecha,
  listAsicPedidoCatalogo,
  listAsicPedidoGarantias,
  listAsicPedidos,
  editAsicPedidoStage,
  reopenAsicPedidoStage,
  updateAsicPedido,
  type AsicPedido,
  type AsicPedidoLinea,
  type AsicPedidoMedioDinero,
  type AsicPedidoModoCobro,
  type AsicPedidoOrigen,
  type AsicPedidoStageKey,
  type AsicPedidoStageState,
  type AsicPedidoTipo,
} from "../lib/asicPedidoFlow";
import "../styles/facturacion.css";
import "../styles/asic-pedidos.css";

function processorKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** Un solo procesador por máquina, aunque en equipos esté repetido con espacios o mayúsculas distintas. */
function uniqueProcessorLabels(values: string[]): string[] {
  const map = new Map<string, string>();
  for (const raw of values) {
    const label = raw.trim().replace(/\s+/g, " ");
    const key = processorKey(label);
    if (!key) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, label);
      continue;
    }
    const prevReadable = /[\s/]/.test(prev);
    const nextReadable = /[\s/]/.test(label);
    if (nextReadable && !prevReadable) map.set(key, label);
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
}

type ModeloOption = { key: string; marca: string; modelo: string };

function modeloOptionsFor(equipos: EquipoASIC[], marca: string): ModeloOption[] {
  const map = new Map<string, ModeloOption>();
  for (const item of equipos) {
    const marcaItem = String(item.marcaEquipo ?? "").trim();
    const modelo = String(item.modelo ?? "").trim();
    if (!modelo) continue;
    const key = `${marcaItem.toLowerCase()}|${modelo.toLowerCase()}`;
    if (!map.has(key)) map.set(key, { key, marca: marcaItem, modelo });
  }
  const marcaKey = marca.trim().toLowerCase();
  const all = [...map.values()].sort((a, b) => a.modelo.localeCompare(b.modelo, "es"));
  if (!marcaKey) return all;
  const matched = all.filter((item) => item.marca.toLowerCase() === marcaKey);
  return matched.length > 0 ? matched : all;
}

function procesadorOptionsFor(equipos: EquipoASIC[], modelo: string, marca: string): string[] {
  const modeloKey = modelo.toLowerCase();
  const marcaKey = marca.toLowerCase();
  const labels: string[] = [];
  for (const item of equipos) {
    const modeloItem = String(item.modelo ?? "").trim();
    const marcaItem = String(item.marcaEquipo ?? "").trim();
    const proc = String(item.procesador ?? "").trim();
    if (!proc || modeloItem.toLowerCase() !== modeloKey) continue;
    if (marcaKey && marcaItem.toLowerCase() !== marcaKey) continue;
    labels.push(proc);
  }
  return uniqueProcessorLabels(labels);
}

function PedidoModeloProcesadorFields({
  equipos,
  marca,
  equipoKey,
  procesador,
  canWrite,
  idPrefix,
  onError,
  onEquipos,
  onChange,
}: {
  equipos: EquipoASIC[];
  marca: string;
  equipoKey: string;
  procesador: string;
  canWrite: boolean;
  idPrefix: string;
  onError: (message: string | null) => void;
  onEquipos: (updater: (prev: EquipoASIC[]) => EquipoASIC[]) => void;
  onChange: (next: { equipoKey: string; procesador: string; marca?: string }) => void;
}) {
  const [locales, setLocales] = useState<ModeloOption[]>([]);
  const [nuevoModelo, setNuevoModelo] = useState("");
  const [nuevoProcesador, setNuevoProcesador] = useState("");
  const [busy, setBusy] = useState<"procesador" | null>(null);

  const modeloOptions = useMemo(() => {
    const base = modeloOptionsFor(equipos, marca);
    const map = new Map(base.map((item) => [item.key, item]));
    for (const item of locales) {
      if (marca.trim() && item.marca.toLowerCase() !== marca.trim().toLowerCase()) continue;
      if (!map.has(item.key)) map.set(item.key, item);
    }
    return [...map.values()].sort((a, b) => a.modelo.localeCompare(b.modelo, "es"));
  }, [equipos, locales, marca]);

  const selected = modeloOptions.find((item) => item.key === equipoKey) ?? null;
  const procesadorOptions = useMemo(
    () => (selected ? procesadorOptionsFor(equipos, selected.modelo, selected.marca) : []),
    [equipos, selected]
  );

  const elegirModelo = (key: string) => {
    const next = modeloOptions.find((item) => item.key === key);
    const procs = next ? procesadorOptionsFor(equipos, next.modelo, next.marca) : [];
    onChange({
      equipoKey: key,
      procesador: procs.length === 1 ? (procs[0] ?? "") : "",
      marca: next?.marca || undefined,
    });
  };

  const agregarModelo = () => {
    const nombre = nuevoModelo.trim().replace(/\s+/g, " ");
    if (!nombre) return;
    if (!marca.trim()) {
      onError("Elegí la marca antes de agregar un modelo.");
      return;
    }
    const key = `${marca.trim().toLowerCase()}|${nombre.toLowerCase()}`;
    const existing = modeloOptions.find((item) => item.key === key);
    if (!existing) {
      setLocales((prev) => [...prev, { key, marca: marca.trim(), modelo: nombre }]);
    }
    onChange({ equipoKey: existing?.key ?? key, procesador: "", marca: marca.trim() });
    setNuevoModelo("");
    onError(null);
  };

  const agregarProcesador = async () => {
    const nombre = nuevoProcesador.trim().replace(/\s+/g, " ");
    if (!nombre) return;
    if (!selected) {
      onError("Elegí el modelo antes de agregar un procesador.");
      return;
    }
    const marcaEquipo = (selected.marca || marca).trim();
    if (!marcaEquipo) {
      onError("Elegí la marca antes de agregar un procesador.");
      return;
    }
    const ya = procesadorOptions.find((item) => processorKey(item) === processorKey(nombre));
    if (ya) {
      onChange({ equipoKey, procesador: ya });
      setNuevoProcesador("");
      onError(null);
      return;
    }
    setBusy("procesador");
    onError(null);
    try {
      const created = await createEquipo({
        marcaEquipo,
        modelo: selected.modelo.trim(),
        procesador: nombre,
        precioUSD: 0,
        marketplaceVisible: false,
      });
      onEquipos((prev) => {
        if (prev.some((item) => item.id === created.id)) return prev;
        return [
          ...prev,
          {
            id: created.id,
            numeroSerie: created.numeroSerie,
            fechaIngreso: created.fechaIngreso,
            marcaEquipo,
            modelo: selected.modelo.trim(),
            procesador: nombre,
            precioUSD: 0,
            marketplaceVisible: false,
          },
        ];
      });
      onChange({ equipoKey, procesador: nombre, marca: marcaEquipo });
      setNuevoProcesador("");
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <label>
        Modelo
        <select value={equipoKey} required onChange={(e) => elegirModelo(e.target.value)}>
          <option value="">Seleccionar modelo</option>
          {modeloOptions.map((item) => (
            <option key={item.key} value={item.key}>
              {item.modelo}
            </option>
          ))}
        </select>
        {equipos.length === 0 && locales.length === 0 ? (
          <small className="text-muted">No hay modelos cargados en la base de equipos ASIC.</small>
        ) : null}
        {canWrite ? (
          <div className="asic-pedidos-addline">
            <input
              id={`${idPrefix}-nuevo-modelo`}
              value={nuevoModelo}
              onChange={(e) => setNuevoModelo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                agregarModelo();
              }}
              maxLength={120}
              placeholder="Nuevo modelo"
            />
            <button type="button" className="asic-pedidos-ghost" disabled={!nuevoModelo.trim()} onClick={agregarModelo}>
              Agregar
            </button>
          </div>
        ) : null}
      </label>
      <label>
        Procesador
        <select value={procesador} required disabled={!selected} onChange={(e) => onChange({ equipoKey, procesador: e.target.value })}>
          <option value="">{selected ? "Seleccionar procesador" : "Seleccionar modelo primero"}</option>
          {procesadorOptions.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        {canWrite ? (
          <div className="asic-pedidos-addline">
            <input
              id={`${idPrefix}-nuevo-procesador`}
              value={nuevoProcesador}
              onChange={(e) => setNuevoProcesador(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                void agregarProcesador();
              }}
              maxLength={120}
              placeholder={selected ? "Nuevo procesador" : "Elegí un modelo primero"}
              disabled={!selected || busy === "procesador"}
            />
            <button
              type="button"
              className="asic-pedidos-ghost"
              disabled={!selected || busy === "procesador" || !nuevoProcesador.trim()}
              onClick={() => void agregarProcesador()}
            >
              Agregar
            </button>
          </div>
        ) : null}
      </label>
    </>
  );
}

type LineaDraft = {
  uid: string;
  marca: string;
  equipoKey: string;
  procesador: string;
  cantidad: string;
};

function emptyLineaDraft(): LineaDraft {
  return {
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    marca: "",
    equipoKey: "",
    procesador: "",
    cantidad: "1",
  };
}

function draftToLinea(equipos: EquipoASIC[], draft: LineaDraft): AsicPedidoLinea | null {
  const selected = modeloOptionsFor(equipos, draft.marca).find((item) => item.key === draft.equipoKey);
  const qty = Number(draft.cantidad);
  if (!draft.marca.trim() || !selected || !draft.procesador.trim() || !Number.isFinite(qty) || qty < 1) return null;
  return {
    marca: draft.marca.trim(),
    equipo: selected.modelo.trim(),
    procesador: draft.procesador.trim(),
    cantidad: qty,
  };
}

function todayISO(): string {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "No se pudo completar la acción.";
}

export function AsicPedidosPage() {
  const { user } = useAuth();
  const canView = canUserAccessScreen(user, "asic-pedidos");
  const canWrite = Boolean(user && user.role !== "lector");
  const canAddClient = Boolean(user && canEditClientes(user));
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get("id") || 0) || null;
  const [pedidos, setPedidos] = useState<AsicPedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    const res = await listAsicPedidos();
    setPedidos(Array.isArray(res.pedidos) ? res.pedidos : []);
  }, []);

  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    setLoading(true);
    void load()
      .catch((e) => {
        if (!cancelled) setErr(errorText(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canView, load]);

  const selected = useMemo(
    () => pedidos.find((pedido) => pedido.id === selectedId) ?? null,
    [pedidos, selectedId]
  );

  const openPedido = (id: number) => {
    setErr(null);
    setParams({ id: String(id) });
  };

  const backToList = () => {
    setErr(null);
    setParams({});
  };

  if (!user || !canView) return <Navigate to="/asic" replace />;

  return (
    <div className="fact-page mineria-page asic-pedidos-page">
      <div className="container py-3">
        {selected ? (
          <PedidoDetail
            pedido={selected}
            canWrite={canWrite}
            canAddClient={canAddClient}
            busy={busy}
            err={err}
            onBack={backToList}
            onError={setErr}
            onRun={async (task) => {
              setBusy(true);
              setErr(null);
              try {
                const next = await task();
                setPedidos((prev) => prev.map((row) => (row.id === next.id ? next : row)));
              } catch (e) {
                setErr(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
            onDeleted={() => {
              setPedidos((prev) => prev.filter((row) => row.id !== selected.id));
              backToList();
            }}
          />
        ) : (
          <PedidoList
            pedidos={pedidos}
            loading={loading}
            err={err}
            canWrite={canWrite}
            canAddClient={canAddClient}
            showCreate={showCreate}
            busy={busy}
            onToggleCreate={() => {
              setErr(null);
              setShowCreate((v) => !v);
            }}
            onOpen={openPedido}
            onCreate={async (body) => {
              setBusy(true);
              setErr(null);
              try {
                const res = await createAsicPedido(body);
                setPedidos((prev) => [res.pedido, ...prev]);
                setShowCreate(false);
                openPedido(res.pedido.id);
              } catch (e) {
                setErr(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          />
        )}
      </div>
    </div>
  );
}

function PedidoList({
  pedidos,
  loading,
  err,
  canWrite,
  canAddClient,
  showCreate,
  busy,
  onToggleCreate,
  onOpen,
  onCreate,
}: {
  pedidos: AsicPedido[];
  loading: boolean;
  err: string | null;
  canWrite: boolean;
  canAddClient: boolean;
  showCreate: boolean;
  busy: boolean;
  onToggleCreate: () => void;
  onOpen: (id: number) => void;
  onCreate: (body: {
    tipo?: AsicPedidoTipo;
    cliente: string;
    clientId?: number;
    origen?: AsicPedidoOrigen;
    marca: string;
    equipo: string;
    procesador: string;
    cantidad: number;
    vendedor?: string;
    tieneComision?: boolean;
    comisionUsd?: number;
    fechaContrato: string;
    contratoRef?: string;
    contacto?: string;
    notas: string;
    aduanaAplica?: boolean;
    lineas?: AsicPedidoLinea[];
  }) => Promise<void>;
}) {
  const [clients, setClients] = useState<Client[]>([]);
  const [equipos, setEquipos] = useState<EquipoASIC[]>([]);
  const [facturas, setFacturas] = useState<AsicBillingDoc[]>([]);
  const [clientId, setClientId] = useState<number | "">("");
  const [tipoPedido, setTipoPedido] = useState<AsicPedidoTipo>("compra");
  const [origen, setOrigen] = useState<AsicPedidoOrigen>("china");
  const [marca, setMarca] = useState("");
  const [equipoKey, setEquipoKey] = useState("");
  const [procesador, setProcesador] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [vendedor, setVendedor] = useState("");
  const [tieneComision, setTieneComision] = useState(false);
  const [comisionUsd, setComisionUsd] = useState("");
  const [fechaContrato, setFechaContrato] = useState(todayISO);
  const [contratoRef, setContratoRef] = useState("");
  const [notas, setNotas] = useState("");
  const [aduanaAplica, setAduanaAplica] = useState(true);
  const [extras, setExtras] = useState<LineaDraft[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [vendedores, setVendedores] = useState<string[]>([]);
  const [contratoRefs, setContratoRefs] = useState<string[]>([]);
  const [nuevoVendedor, setNuevoVendedor] = useState("");
  const [nuevaReferencia, setNuevaReferencia] = useState("");
  const [catalogBusy, setCatalogBusy] = useState<"vendedor" | "contrato_ref" | "contacto" | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getClients()
      .then((r) => {
        if (cancelled) return;
        const hosting = ((r.clients ?? []) as Client[]).filter((c) => !isClienteTiendaOnline(c));
        setClients(hosting);
      })
      .catch(() => {
        if (!cancelled) setClients([]);
      });
    void getEquipos()
      .then((r) => {
        if (!cancelled) setEquipos(Array.isArray(r.items) ? r.items : []);
      })
      .catch(() => {
        if (!cancelled) setEquipos([]);
      });
    void getInvoices({ source: "asic" })
      .then((r) => {
        if (cancelled) return;
        setFacturas(
          (r.invoices ?? []).map((row) => ({
            id: Number(row.id),
            number: String(row.number ?? ""),
            type: String(row.type ?? ""),
            clientName: String(row.clientName ?? ""),
            date: String(row.date ?? ""),
            total: Number(row.total) || 0,
            relatedInvoiceId: row.relatedInvoiceId,
            relatedInvoiceNumber: row.relatedInvoiceNumber,
            documentContext: row.documentContext,
          }))
        );
      })
      .catch(() => {
        if (!cancelled) setFacturas([]);
      });
    void listAsicPedidoCatalogo()
      .then((r) => {
        if (cancelled) return;
        setVendedores(Array.isArray(r.vendedores) ? r.vendedores : []);
        setContratoRefs(Array.isArray(r.contratoRefs) ? r.contratoRefs : []);
      })
      .catch(() => {
        if (!cancelled) {
          setVendedores([]);
          setContratoRefs([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const modeloOptions = useMemo(() => modeloOptionsFor(equipos, marca), [equipos, marca]);

  const modeloSeleccionado = modeloOptions.find((item) => item.key === equipoKey) ?? null;

  const procesadorOptions = useMemo(() => {
    if (!modeloSeleccionado) return [];
    return procesadorOptionsFor(equipos, modeloSeleccionado.modelo, modeloSeleccionado.marca);
  }, [equipos, modeloSeleccionado]);

  useEffect(() => {
    if (!procesador) return;
    const canonical = procesadorOptions.find((item) => processorKey(item) === processorKey(procesador));
    if (canonical && canonical !== procesador) setProcesador(canonical);
  }, [procesador, procesadorOptions]);

  const saveCatalogName = async (
    tipo: "vendedor" | "contrato_ref" | "contacto",
    raw: string,
    clearDraft: (value: string) => void,
    select: (value: string) => void,
    setOptions: (updater: (prev: string[]) => string[]) => void
  ) => {
    const nombre = raw.trim().replace(/\s+/g, " ");
    if (!nombre) return false;
    setCatalogBusy(tipo);
    setCatalogError(null);
    try {
      const saved = await createAsicPedidoCatalogo(tipo, nombre);
      const key = saved.nombre.trim().toLocaleLowerCase("es");
      setOptions((prev) => {
        const without = prev.filter((item) => item.trim().toLocaleLowerCase("es") !== key);
        return [...without, saved.nombre].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
      });
      select(saved.nombre);
      clearDraft("");
      return true;
    } catch (e) {
      setCatalogError(errorText(e));
      return false;
    } finally {
      setCatalogBusy(null);
    }
  };

  return (
    <>
      <div className="asic-pedidos-head">
        <div>
          <h1>Seguimiento de pedidos ASIC</h1>
          <p className="asic-pedidos-lead">
            La compra arranca con el contrato y llega hasta la instalación en Ayolas. La reparación sigue el equipo desde el datacenter al taller en Asunción y de vuelta, hasta que se prende de nuevo.
          </p>
        </div>
        <div className="asic-pedidos-actions">
          <Link to="/asic" className="asic-pedidos-ghost">
            Volver a Equipos ASIC
          </Link>
          {canWrite ? (
            <button type="button" className="asic-pedidos-primary" onClick={onToggleCreate}>
              {showCreate ? "Cerrar" : "Nuevo pedido"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="asic-pedidos-flow" aria-label="Etapas del proceso">
        {(showCreate && tipoPedido === "reparacion" ? ASIC_REPARACION_FLOW_LABELS : ASIC_COMPRA_FLOW_LABELS).map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>

      {err ? <div className="asic-pedidos-error">{err}</div> : null}

      {showCreate ? (
        <form
          className="asic-pedidos-card mb-3"
          onSubmit={(e) => {
            e.preventDefault();
            const qty = Number(cantidad);
            const selected = clients.find((c) => String(c.id) === String(clientId));
            const modelo = modeloSeleccionado?.modelo.trim() ?? "";
            const comision = Number(comisionUsd.replace(",", "."));
            if (!selected) {
              setCatalogError("Elegí un cliente de hosting o ASIC.");
              return;
            }
            if (!marca.trim() || !modelo || !procesador.trim()) {
              setCatalogError("Elegí marca, modelo y procesador.");
              return;
            }
            const reparacion = tipoPedido === "reparacion";
            if (!reparacion && !vendedor.trim()) {
              setCatalogError("Indicá el vendedor.");
              return;
            }
            if (!fechaContrato || !Number.isFinite(qty) || qty < 1) return;
            const lineas: AsicPedidoLinea[] = [];
            for (const draft of extras) {
              const linea = draftToLinea(equipos, draft);
              if (!linea) {
                setCatalogError("Completá marca, modelo, procesador y cantidad de cada equipo de la operación.");
                return;
              }
              lineas.push(linea);
            }
            if (!reparacion && tieneComision && !Number.isFinite(comision)) {
              setCatalogError("Indicá el monto de la comisión en USD.");
              return;
            }
            setCatalogError(null);
            const name = `${String(selected.name ?? "").trim()}${selected.name2?.trim() ? ` ${selected.name2.trim()}` : ""}`.trim();
            const code = String(selected.code ?? "").trim();
            void onCreate({
              tipo: tipoPedido,
              cliente: code && name ? `${code} - ${name}` : name || code,
              clientId: Number(selected.id),
              marca: marca.trim(),
              equipo: modelo,
              procesador: procesador.trim(),
              cantidad: qty,
              ...(lineas.length > 0 ? { lineas } : {}),
              fechaContrato,
              notas: notas.trim(),
              ...(reparacion
                ? {}
                : {
                    origen,
                    vendedor: vendedor.trim(),
                    tieneComision,
                    ...(tieneComision ? { comisionUsd: comision } : {}),
                    contratoRef: contratoRef.trim(),
                    aduanaAplica: origen === "china" ? true : aduanaAplica,
                  }),
            });
          }}
        >
          <h2 className="h6 fw-bold mb-3">
            {tipoPedido === "reparacion" ? "Reparación de equipos ASIC" : "Compra de equipos ASIC"}
          </h2>
          <div className="asic-pedidos-choice mb-3">
            <button type="button" className={tipoPedido === "compra" ? "is-on" : ""} onClick={() => setTipoPedido("compra")}>
              <strong>Compra de equipos</strong>
              <span>Contrato, cobro, proveedor e instalación en Ayolas.</span>
            </button>
            <button type="button" className={tipoPedido === "reparacion" ? "is-on" : ""} onClick={() => setTipoPedido("reparacion")}>
              <strong>Reparación de equipos</strong>
              <span>Del datacenter al taller en Asunción y de vuelta a Ayolas.</span>
            </button>
          </div>
          {catalogError ? <div className="asic-pedidos-error">{catalogError}</div> : null}
          <div className="asic-pedidos-form">
            <div className="span-2">
              <span className="asic-pedidos-label">Cliente</span>
              <BillingHostingClientPicker
                listId="asic-pedido-cliente"
                clients={clients}
                selectedClientId={clientId}
                onSelectClientId={(id) => setClientId(id === "" ? "" : Number(id))}
                canAdd={canAddClient}
                onClientCreated={async (created) => {
                  const r = await getClients();
                  const hosting = ((r.clients ?? []) as Client[]).filter((c) => !isClienteTiendaOnline(c));
                  setClients(hosting);
                  if (created.id > 0) setClientId(created.id);
                }}
                emptyHint="No hay clientes de hosting ni ASIC. Agregá uno con el botón de abajo."
              />
            </div>
            {tipoPedido === "compra" ? (
            <label>
              Origen de las máquinas
              <select
                value={origen}
                onChange={(e) => {
                  const next = e.target.value === "paraguay" ? "paraguay" : "china";
                  setOrigen(next);
                  if (next === "china") setAduanaAplica(true);
                }}
              >
                <option value="china">China</option>
                <option value="paraguay">Paraguay</option>
              </select>
            </label>
            ) : null}
            <label>
              Cantidad
              <input value={cantidad} onChange={(e) => setCantidad(e.target.value)} required inputMode="numeric" min={1} />
            </label>
            <div>
              <span className="asic-pedidos-label" id="asic-pedido-marca">Marca</span>
              <AsicCotizadorCatalogSelect
                tipo="marca"
                value={marca}
                onChange={(value) => {
                  setMarca(value);
                  setEquipoKey((prev) => {
                    const current = modeloOptions.find((item) => item.key === prev);
                    if (current?.marca && value && current.marca.toLowerCase() !== value.trim().toLowerCase()) {
                      setProcesador("");
                      return "";
                    }
                    return prev;
                  });
                }}
                labelId="asic-pedido-marca"
                placeholder="Seleccionar marca"
                searchPlaceholder="Buscar marca…"
                addLabel="Agregar nueva marca"
                newTitle="Nueva marca"
                allowCreate={canWrite}
                onError={setCatalogError}
              />
            </div>
            <PedidoModeloProcesadorFields
              equipos={equipos}
              marca={marca}
              equipoKey={equipoKey}
              procesador={procesador}
              canWrite={canWrite}
              idPrefix="asic-pedido"
              onError={setCatalogError}
              onEquipos={setEquipos}
              onChange={({ equipoKey: nextKey, procesador: nextProc, marca: nextMarca }) => {
                setEquipoKey(nextKey);
                setProcesador(nextProc);
                if (nextMarca) setMarca(nextMarca);
              }}
            />
            <div className="span-2">
              {extras.map((draft) => (
                <ExtraLineaEditor
                  key={draft.uid}
                  equipos={equipos}
                  draft={draft}
                  canWrite={canWrite}
                  onChange={(next) => setExtras((prev) => prev.map((item) => (item.uid === draft.uid ? next : item)))}
                  onRemove={() => setExtras((prev) => prev.filter((item) => item.uid !== draft.uid))}
                  onError={setCatalogError}
                  onEquipos={setEquipos}
                />
              ))}
              <button type="button" className="asic-pedidos-ghost" onClick={() => setExtras((prev) => [...prev, emptyLineaDraft()])}>
                Agregar otro equipo a esta operación
              </button>
            </div>
            {tipoPedido === "compra" ? (
              <>
            <label>
              <span className="asic-pedidos-label">Vendedor</span>
              <select value={vendedor} required onChange={(e) => setVendedor(e.target.value)}>
                <option value="">Seleccionar vendedor</option>
                {vendedores.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <div className="asic-pedidos-addline">
                <input
                  value={nuevoVendedor}
                  onChange={(e) => setNuevoVendedor(e.target.value)}
                  maxLength={200}
                  placeholder="Nuevo vendedor"
                />
                <button
                  type="button"
                  className="asic-pedidos-ghost"
                  disabled={catalogBusy === "vendedor" || !nuevoVendedor.trim()}
                  onClick={() => void saveCatalogName("vendedor", nuevoVendedor, setNuevoVendedor, setVendedor, setVendedores)}
                >
                  Agregar
                </button>
              </div>
            </label>
            <div>
              <span className="asic-pedidos-label">Comisión</span>
              <div className="asic-pedidos-choice">
                <button type="button" className={!tieneComision ? "is-on" : ""} onClick={() => setTieneComision(false)}>
                  <strong>Sin comisión</strong>
                </button>
                <button type="button" className={tieneComision ? "is-on" : ""} onClick={() => setTieneComision(true)}>
                  <strong>Con comisión</strong>
                </button>
              </div>
            </div>
            {tieneComision ? (
              <label>
                Monto de la comisión (USD)
                <input value={comisionUsd} onChange={(e) => setComisionUsd(e.target.value)} inputMode="decimal" required placeholder="0,00" />
              </label>
            ) : null}
              </>
            ) : null}
            <label>
              {tipoPedido === "reparacion" ? "Fecha de apertura" : "Fecha de firma"}
              <input type="date" value={fechaContrato} onChange={(e) => setFechaContrato(e.target.value)} required />
            </label>
            {tipoPedido === "compra" ? (
              <>
            <div>
              <span className="asic-pedidos-label">Referencia del contrato</span>
              <ContratoRefField
                value={contratoRef}
                options={contratoRefs}
                draft={nuevaReferencia}
                busy={catalogBusy === "contrato_ref"}
                emptyLabel="Sin referencia"
                onChange={setContratoRef}
                onDraft={setNuevaReferencia}
                onAdd={() => saveCatalogName("contrato_ref", nuevaReferencia, setNuevaReferencia, setContratoRef, setContratoRefs)}
              />
            </div>
            {origen === "paraguay" ? (
              <label className="span-2" style={{ flexDirection: "row", alignItems: "center", gap: "0.5rem" }}>
                <input
                  type="checkbox"
                  checked={aduanaAplica}
                  onChange={(e) => setAduanaAplica(e.target.checked)}
                  style={{ width: "1rem", height: "1rem" }}
                />
                Este pedido pasa por aduana
              </label>
            ) : (
              <p className="span-2 text-muted small mb-0">Un pedido desde China pasa por aduana antes de ir a Ayolas.</p>
            )}
              </>
            ) : (
              <p className="span-2 text-muted small mb-0">
                Se abre el ticket y el equipo sale del datacenter de Ayolas, se revisa en el taller de Asunción y vuelve para encenderse de nuevo.
              </p>
            )}
            <label className="span-2">
              Notas
              <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} maxLength={2000} />
            </label>
          </div>
          <div className="asic-pedidos-actions mt-3">
            <button type="submit" className="asic-pedidos-primary" disabled={busy}>
              {busy ? "Guardando…" : tipoPedido === "reparacion" ? "Crear reparación y seguir" : "Crear pedido y seguir"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="asic-pedidos-card">
        {loading ? (
          <p className="text-muted mb-0">Cargando pedidos…</p>
        ) : pedidos.length === 0 ? (
          <p className="text-muted mb-0">Todavía no hay pedidos. El seguimiento empieza con la firma del contrato.</p>
        ) : (
          <div className="table-responsive">
            <table className="asic-pedidos-table">
              <thead>
                <tr>
                  <th>Nº operación</th>
                  <th>Fecha de ticket</th>
                  <th>Cliente</th>
                  <th>Origen</th>
                  <th>Equipo</th>
                  <th>Precio</th>
                  <th>Etapa</th>
                </tr>
              </thead>
              {pedidos.map((pedido) => {
                  const lineas = asicPedidoLineas(pedido);
                  const total = asicPedidoCantidadTotal(pedido);
                  const ticket = asicPedidoFechaTicket(pedido);
                  const precio = asicPedidoPrecioCliente(pedido);
                  const venta = ventaPrecioOperacion(pedido, equipos);
                  const documento = ventaDocumento(pedido, facturas);
                  const facturaSel = String(pedido.etapas.documentos?.numeroFactura || pedido.facturaNumero || "").trim();
                  const reciboSel = String(pedido.etapas.documentos?.numeroRecibo || "").trim();
                  return (
                    <tbody key={pedido.id} className="asic-op-group" onClick={() => onOpen(pedido.id)}>
                      {lineas.map((linea, index) => (
                        <tr key={`${pedido.id}-${linea.equipo}-${index}`} className={index === 0 ? undefined : "asic-op-cont"}>
                          {index === 0 ? (
                            <td rowSpan={lineas.length}>
                              <strong className="asic-op-num">{asicPedidoNumeroOperacion(pedido.id)}</strong>
                            </td>
                          ) : null}
                          {index === 0 ? (
                            <td rowSpan={lineas.length}>{ticket ? formatAsicPedidoFecha(ticket) : "—"}</td>
                          ) : null}
                          {index === 0 ? (
                            <td rowSpan={lineas.length}>
                              <div className="asic-cliente">
                                <span className="asic-cliente-mark" aria-hidden="true">
                                  <i className="bi bi-person" />
                                </span>
                                <div>
                                  <strong>{pedido.cliente}</strong>
                                  <div className="text-muted small">
                                    {total} equipo{total === 1 ? "" : "s"}
                                  </div>
                                </div>
                              </div>
                            </td>
                          ) : null}
                          {index === 0 ? (
                            <td rowSpan={lineas.length}>
                              <span className="asic-pedidos-origin">
                                {pedido.tipo === "reparacion" ? (
                                  <RepairMark />
                                ) : pedido.origen === "china" ? (
                                  <span className="asic-pedidos-origin-flag" title="China" role="img" aria-label="China">
                                    <FlagChina />
                                  </span>
                                ) : (
                                  <>
                                    <FlagParaguay />
                                    {asicPedidoOrigenLabel(pedido.origen)}
                                  </>
                                )}
                              </span>
                            </td>
                          ) : null}
                          <td>
                            <EquipoCell
                              linea={linea}
                              equipos={equipos}
                              vendedor={index === 0 ? pedido.vendedor : ""}
                              tieneComision={pedido.tieneComision}
                              comisionUsd={pedido.comisionUsd}
                            />
                          </td>
                          {index === 0 ? (
                            <td rowSpan={lineas.length}>
                              {pedido.tipo === "compra" ? (
                                <div className="asic-precio-cell">
                                  {documento ? <strong>{formatUsd(documento.invoice.total)}</strong> : <span>Precio —</span>}
                                  <span className="asic-precio-doc">Factura {facturaSel || "pendiente"}</span>
                                  <span className="asic-precio-doc">Recibo {reciboSel || "pendiente"}</span>
                                  {venta
                                    ? venta.partes.map((parte) => (
                                        <span key={`${parte.nombre}-${parte.unit}`} className="asic-precio-unit">
                                          <strong>{formatUsd(parte.unit)}</strong>
                                          {venta.partes.length > 1 ? ` ${parte.nombre}` : " Precio por equipo"}
                                        </span>
                                      ))
                                    : null}
                                </div>
                              ) : precio != null ? (
                                formatUsd(precio)
                              ) : (
                                "—"
                              )}
                            </td>
                          ) : null}
                          {index === 0 ? (
                            <td rowSpan={lineas.length}>
                              <div className="asic-etapa-row">
                                <EtapaStatus pedido={pedido} />
                                <OperacionMark cerrado={pedido.etapaActual === "completo"} />
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function PedidoDetail({
  pedido,
  canWrite,
  canAddClient,
  busy,
  err,
  onBack,
  onError,
  onRun,
  onDeleted,
}: {
  pedido: AsicPedido;
  canWrite: boolean;
  canAddClient: boolean;
  busy: boolean;
  err: string | null;
  onBack: () => void;
  onError: (message: string | null) => void;
  onRun: (task: () => Promise<AsicPedido>) => Promise<void>;
  onDeleted: () => void;
}) {
  const stages = asicPedidoStagesFor(pedido).filter((key) => key !== "rep_aceptacion");
  const doneCount = stages.filter((key) => pedido.etapas[key]?.status === "done").length;
  const [precioVenta, setPrecioVenta] = useState<number | null>(pedido.tipo === "reparacion" ? asicPedidoPrecioCliente(pedido) : null);
  const autoPrecio = useRef<number | null>(null);

  useEffect(() => {
    if (pedido.tipo === "reparacion") {
      setPrecioVenta(asicPedidoPrecioCliente(pedido));
      return;
    }
    const facturaId = pedido.facturaId ?? null;
    let cancelled = false;
    void (async () => {
      try {
        const invRes = await getInvoices({ source: "asic" });
        if (cancelled) return;
        const invoices = (invRes.invoices ?? []).map((row) => ({
          id: Number(row.id),
          number: String(row.number ?? ""),
          type: String(row.type ?? ""),
          clientName: String(row.clientName ?? ""),
          date: String(row.date ?? ""),
          total: Number(row.total) || 0,
          relatedInvoiceId: row.relatedInvoiceId,
          relatedInvoiceNumber: row.relatedInvoiceNumber,
          documentContext: row.documentContext,
        }));
        const linked = ventaDocumento(pedido, invoices);
        if (linked) {
          setPrecioVenta(linked.invoice.total);
          return;
        }
        const broad = await getInvoices();
        if (cancelled) return;
        const allInvoices = (broad.invoices ?? []).map((row) => ({
          id: Number(row.id),
          number: String(row.number ?? ""),
          type: String(row.type ?? ""),
          clientName: String(row.clientName ?? ""),
          date: String(row.date ?? ""),
          total: Number(row.total) || 0,
          relatedInvoiceId: row.relatedInvoiceId,
          relatedInvoiceNumber: row.relatedInvoiceNumber,
          documentContext: row.documentContext,
        }));
        const linkedAny = ventaDocumento(pedido, allInvoices);
        if (linkedAny) {
          setPrecioVenta(linkedAny.invoice.total);
          return;
        }
        if (facturaId == null) {
          setPrecioVenta(null);
          return;
        }
        const full = await getInvoiceById(facturaId);
        if (!cancelled) setPrecioVenta(Number(full.invoice.total) || null);
      } catch {
        if (cancelled || facturaId == null) {
          if (!cancelled) setPrecioVenta(null);
          return;
        }
        try {
          const full = await getInvoiceById(facturaId);
          if (!cancelled) setPrecioVenta(Number(full.invoice.total) || null);
        } catch {
          if (!cancelled) setPrecioVenta(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pedido]);
  useEffect(() => {
    if (!canWrite || pedido.etapaActual !== "rep_precio_cliente") return;
    if (autoPrecio.current === pedido.id) return;
    const quote = pedido.etapas.rep_cotizacion;
    if (quote?.status !== "done") return;
    autoPrecio.current = pedido.id;
    const monto = quote.montoUsd;
    void onRun(() =>
      confirmAsicPedidoStage(pedido.id, "rep_precio_cliente", {
        fecha: quote.fecha || todayISO(),
        notas: "",
        ...(monto != null && Number.isFinite(monto) ? { montoUsd: monto } : {}),
      }).then((r) => r.pedido)
    );
  }, [canWrite, onRun, pedido.id, pedido.etapaActual, pedido.etapas.rep_cotizacion]);
  const autoAceptacion = useRef<number | null>(null);
  useEffect(() => {
    if (!canWrite || pedido.etapaActual !== "rep_aceptacion") return;
    if (autoAceptacion.current === pedido.id) return;
    const quote = pedido.etapas.rep_cotizacion;
    if (quote?.status !== "done") return;
    autoAceptacion.current = pedido.id;
    void onRun(() =>
      confirmAsicPedidoStage(pedido.id, "rep_aceptacion", {
        fecha: quote.fecha || pedido.etapas.rep_precio_cliente?.fecha || todayISO(),
        notas: "",
      }).then((r) => r.pedido)
    );
  }, [canWrite, onRun, pedido.id, pedido.etapaActual, pedido.etapas.rep_cotizacion, pedido.etapas.rep_precio_cliente?.fecha]);
  const customsStillOpen =
    pedido.tipo !== "reparacion" &&
    pedido.origen === "paraguay" &&
    pedido.etapas.aduana_llegada?.status !== "done" &&
    pedido.etapas.aduana_salida?.status !== "done" &&
    pedido.etapas.camino_ayolas?.status !== "done";
  const diasAcumulados = asicPedidoDiasAcumulados(pedido, todayISO());

  return (
    <>
      <div className="asic-pedidos-head">
        <div>
          <p className="asic-op-num asic-op-num--detail">{asicPedidoNumeroOperacion(pedido.id)}</p>
          <h1>{pedido.cliente}</h1>
          <p className="asic-pedidos-lead">
            {asicPedidoLineas(pedido).map((linea, index) => {
              const name = [linea.marca, linea.equipo, linea.procesador].filter(Boolean).join(" · ") || linea.equipo;
              return (
                <span key={`${linea.equipo}-${index}`} className="asic-op-line">
                  {name} · {linea.cantidad} equipo{linea.cantidad === 1 ? "" : "s"}
                </span>
              );
            })}
            <span className="asic-op-line">
              {pedido.tipo === "reparacion" ? "Reparación de equipos ASIC" : `Origen ${asicPedidoOrigenLabel(pedido.origen)}`}
            </span>
            <span className="asic-op-line">
              Ticket {asicPedidoFechaTicket(pedido) ? formatAsicPedidoFecha(asicPedidoFechaTicket(pedido)) : "—"}
            </span>
            <span className="asic-op-line">
              {diasAcumulados == null
                ? "Días acumulados —"
                : diasAcumulados === 1
                  ? "1 día acumulado"
                  : `${diasAcumulados} días acumulados`}
            </span>
            <span className="asic-op-line">
              Precio {precioVenta != null ? formatUsd(precioVenta) : "—"}
            </span>
          </p>
        </div>
        <div className="asic-pedidos-actions">
          <button type="button" className="asic-pedidos-ghost" onClick={onBack}>
            Volver al listado
          </button>
          {canWrite ? (
            <button
              type="button"
              className="asic-pedidos-danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`¿Eliminar el pedido de ${pedido.cliente}?`)) return;
                void onRun(async () => {
                  await deleteAsicPedido(pedido.id);
                  onDeleted();
                  return pedido;
                });
              }}
            >
              Eliminar
            </button>
          ) : null}
        </div>
      </div>

      {err ? <div className="asic-pedidos-error">{err}</div> : null}

      {canWrite ? <OperacionMasEquipos pedido={pedido} busy={busy} onRun={onRun} /> : null}

      {pedido.notas ? <p className="asic-pedidos-card mb-3">{pedido.notas}</p> : null}

      <PedidoTracking
        pedido={pedido}
        stages={stages}
        doneCount={doneCount}
        canWrite={canWrite}
        canAddClient={canAddClient}
        busy={busy}
        customsStillOpen={customsStillOpen}
        onError={onError}
        onRun={onRun}
      />
    </>
  );
}

function PedidoTracking({
  pedido,
  stages,
  doneCount,
  canWrite,
  canAddClient,
  busy,
  customsStillOpen,
  onError,
  onRun,
}: {
  pedido: AsicPedido;
  stages: AsicPedidoStageKey[];
  doneCount: number;
  canWrite: boolean;
  canAddClient: boolean;
  busy: boolean;
  customsStillOpen: boolean;
  onError: (message: string | null) => void;
  onRun: (task: () => Promise<AsicPedido>) => Promise<void>;
}) {
  const etapaActual = pedido.etapaActual;
  const completo = etapaActual === "completo";
  const currentKey: AsicPedidoStageKey = etapaActual === "completo" ? (stages[stages.length - 1] ?? "instalado") : etapaActual;
  const currentIndex = Math.max(0, stages.indexOf(currentKey));
  const fill = stages.length <= 1 ? 100 : (currentIndex / (stages.length - 1)) * 100;
  const lastDoneKey = [...stages].reverse().find((key) => pedido.etapas[key]?.status === "done");
  const lastDone = lastDoneKey ? pedido.etapas[lastDoneKey] : undefined;
  const headline = asicPedidoEtapaLabel(pedido);
  const origen = pedido.origen === "china" ? "China" : "Paraguay";
  const doneStages = stages.filter((key) => pedido.etapas[key]?.status === "done");
  const cobroPendiente = asicPedidoCobroPendiente(pedido);
  const [facturas, setFacturas] = useState<AsicBillingDoc[]>([]);
  const [garantiasEmitidas, setGarantiasEmitidas] = useState<AsicPedidoGarantiaDoc[]>([]);
  const [editingKey, setEditingKey] = useState<AsicPedidoStageKey | null>(null);

  useEffect(() => {
    setEditingKey(null);
  }, [pedido.id]);

  useEffect(() => {
    if (pedido.tipo === "reparacion") return;
    let cancelled = false;
    void getInvoices({ source: "asic" })
      .then((r) => {
        if (cancelled) return;
        setFacturas(
          (r.invoices ?? []).map((row) => ({
            id: Number(row.id),
            number: String(row.number ?? ""),
            type: String(row.type ?? ""),
            clientName: String(row.clientName ?? ""),
            date: String(row.date ?? ""),
            total: Number(row.total) || 0,
            relatedInvoiceId: row.relatedInvoiceId,
            relatedInvoiceNumber: row.relatedInvoiceNumber,
            documentContext: row.documentContext,
          }))
        );
      })
      .catch(() => {
        if (!cancelled) setFacturas([]);
      });
    void listAsicPedidoGarantias()
      .then((r) => {
        if (!cancelled) setGarantiasEmitidas(Array.isArray(r.garantias) ? r.garantias : []);
      })
      .catch(() => {
        if (!cancelled) setGarantiasEmitidas([]);
      });
    return () => {
      cancelled = true;
    };
  }, [pedido.id, pedido.tipo]);

  return (
    <>
      <section className="asic-track-card">
        <p className="asic-track-kicker">{completo ? "Pedido instalado" : `Etapa ${currentIndex + 1} de ${stages.length}`}</p>
        <h2>{headline}</h2>
        <p className="asic-track-update">
          {lastDone?.fecha
            ? `Última actualización: ${formatAsicPedidoFecha(lastDone.fecha)}${lastDoneKey ? ` · ${asicPedidoStageTitle(lastDoneKey, pedido.origen)}` : ""}`
            : "Todavía no hay una etapa confirmada."}
        </p>
        {cobroPendiente.garantia ? (
          <aside className="asic-track-alert">
            <p className="asic-track-alert-kicker">Garantía</p>
            <p className="asic-track-alert-title">{cobroPendiente.recibo ? "Pendiente de pago completo" : "Falta el comprobante"}</p>
            <p className="asic-track-alert-text">
              {cobroPendiente.recibo
                ? "Se emite junto con el recibo, cuando llegue el dinero."
                : "El recibo ya está. El comprobante se emite con el pago completo."}
            </p>
          </aside>
        ) : null}
        <div className="asic-track-ends">
          {pedido.tipo === "reparacion" ? (
            <>
              <span>Sale de Ayolas</span>
              <span>Vuelve a Ayolas</span>
            </>
          ) : (
            <>
              <span className="asic-track-origen">
                Origen: {pedido.origen === "china" ? <FlagChina /> : <FlagParaguay />}
                {origen}
              </span>
              <span className="asic-track-destino">
                <i className="bi bi-hdd-rack" aria-hidden="true" />
                Destino: Ayolas
              </span>
            </>
          )}
        </div>
        <div className="asic-track-scroll">
          <div className="asic-track-rail-wrap">
            <div className="asic-track-rail" aria-hidden="true">
              <div className="asic-track-fill" style={{ width: `${completo ? 100 : fill}%` }} />
            </div>
            <ol className="asic-track-dots">
              {stages.map((key, index) => {
                const done = pedido.etapas[key]?.status === "done";
                const current = !completo && key === pedido.etapaActual;
                const esperaGarantia = key === "documentos" && cobroPendiente.garantia;
                return (
                  <li key={key} className={esperaGarantia ? "is-alert" : undefined}>
                    <span
                      className={`asic-track-dot${done ? " is-done" : ""}${current ? " is-current" : ""}`}
                      style={done ? { animationDelay: `${index * 70}ms` } : undefined}
                      title={esperaGarantia ? "Garantía pendiente de pago completo" : asicPedidoStageTitle(key, pedido.origen)}
                    >
                      <i className={`bi ${asicPedidoStageIcon(key, pedido.origen)}`} aria-hidden="true" />
                    </span>
                    <span className="asic-track-name">
                      {asicPedidoStageShort(key)}
                      {esperaGarantia ? <em>Garantía</em> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
        <div className="asic-track-facts">
          <span>{doneCount} confirmada{doneCount === 1 ? "" : "s"}</span>
          {pedido.tipo === "reparacion" ? (
            <span>Taller en Asunción</span>
          ) : (
            <>
          <span>{pedido.aduanaAplica ? "Pasa por aduana" : "Sin aduana"}</span>
          {pedido.vendedor ? <span>Vendedor: {pedido.vendedor}</span> : null}
          <span>
            {pedido.tieneComision
              ? `Comisión ${Number(pedido.comisionUsd ?? 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
              : "Sin comisión"}
          </span>
            </>
          )}
        </div>
        {canWrite && customsStillOpen ? (
          <div className="asic-pedidos-actions">
            <button
              type="button"
              className="asic-pedidos-ghost"
              disabled={busy}
              onClick={() => void onRun(() => updateAsicPedido(pedido.id, { aduanaAplica: !pedido.aduanaAplica }).then((r) => r.pedido))}
            >
              {pedido.aduanaAplica ? "Marcar que no pasa por aduana" : "Marcar que sí pasa por aduana"}
            </button>
          </div>
        ) : null}
        {!pedido.aduanaAplica && pedido.tipo !== "reparacion" ? (
          <p className="asic-track-note">Este pedido no pasa por aduana. Sale del proveedor y sigue hacia Ayolas.</p>
        ) : null}
      </section>

      <section className="asic-track-card">
        <p className="asic-track-kicker">Cronograma</p>
        <h2>Etapas confirmadas</h2>
        {doneStages.length === 0 ? <p className="asic-track-update">Cuando confirmes la primera etapa, queda registrada acá.</p> : null}
        <ol className="asic-log">
          {doneStages.map((key) => {
            const state = pedido.etapas[key];
            if (!state) return null;
            return (
              <li key={key} className={editingKey === key ? "is-editing" : undefined}>
                <span className="asic-log-mark" aria-hidden="true" title={asicPedidoStageTitle(key, pedido.origen)}>
                  <i className={`bi ${asicPedidoStageIcon(key, pedido.origen)}`} />
                </span>
                <div className="asic-log-body">
                  <span className="asic-log-date">{state.fecha ? formatAsicPedidoFecha(state.fecha) : "—"}</span>
                  <strong>{asicPedidoStageTitle(key, pedido.origen)}</strong>
                  {editingKey === key && canWrite ? (
                    <StageForm
                      pedido={pedido}
                      stage={key}
                      saved={state}
                      busy={busy}
                      canAddClient={canAddClient}
                      onError={onError}
                      onCancel={() => setEditingKey(null)}
                      onSubmit={(body) =>
                        void onRun(async () => {
                          const res = await editAsicPedidoStage(pedido.id, key, body);
                          setEditingKey(null);
                          return res.pedido;
                        })
                      }
                    />
                  ) : (
                    <>
                      {key === "documentos" && state.modoCobro === "factura_recibo" ? (
                        <DocumentosVinculo pedido={pedido} facturas={facturas} garantias={garantiasEmitidas} state={state} />
                      ) : (
                        <p>{asicPedidoStageSummary(key, state) || asicPedidoStageDetail(key)}</p>
                      )}
                      {key === "documentos" && cobroPendiente.garantia ? (
                        <aside className="asic-track-alert asic-track-alert--inline">
                          <p className="asic-track-alert-kicker">Garantía</p>
                          <p className="asic-track-alert-title">Pendiente de pago completo</p>
                          <p className="asic-track-alert-text">Se completa al emitir el recibo.</p>
                        </aside>
                      ) : null}
                      {state.notas ? <p>{state.notas}</p> : null}
                      {canWrite ? (
                        <div className="asic-pedidos-actions">
                          <button type="button" className="asic-pedidos-ghost" disabled={busy} onClick={() => setEditingKey(key)}>
                            Editar
                          </button>
                          <button
                            type="button"
                            className="asic-pedidos-ghost"
                            disabled={busy}
                            onClick={() => {
                              if (!window.confirm("Se borran esta etapa y las posteriores. ¿Reabrir?")) return;
                              setEditingKey(null);
                              void onRun(() => reopenAsicPedidoStage(pedido.id, key).then((r) => r.pedido));
                            }}
                          >
                            Reabrir desde acá
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </li>
            );
          })}
          {!completo && currentKey && currentKey !== "rep_precio_cliente" && currentKey !== "rep_aceptacion" ? (
            <li className="is-editing">
              <span className="asic-log-mark" aria-hidden="true" title={asicPedidoStageTitle(currentKey, pedido.origen)}>
                <i className={`bi ${asicPedidoStageIcon(currentKey, pedido.origen)}`} />
              </span>
              <div className="asic-log-body">
                <span className="asic-log-date">En curso</span>
                <strong>{asicPedidoStageTitle(currentKey, pedido.origen)}</strong>
                <p>{asicPedidoStageDetail(currentKey)}</p>
                {canWrite ? (
                  <StageForm
                    pedido={pedido}
                    stage={currentKey}
                    busy={busy}
                    canAddClient={canAddClient}
                    onError={onError}
                    onSubmit={(body) => void onRun(() => confirmAsicPedidoStage(pedido.id, currentKey, body).then((r) => r.pedido))}
                    onLinkInvoice={(hit) =>
                      void onRun(() =>
                        updateAsicPedido(pedido.id, {
                          facturaId: hit.invoice.id,
                          facturaNumero: hit.invoice.number,
                          facturaTitular: hit.invoice.clientName,
                        }).then((r) => r.pedido)
                      )
                    }
                  />
                ) : (
                  <p className="asic-track-note">Esta etapa está pendiente de confirmación.</p>
                )}
              </div>
            </li>
          ) : null}
        </ol>
      </section>
    </>
  );
}

function foldEquipoName(raw: string): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function equipoCatalogoPrecio(equipos: EquipoASIC[], linea: AsicPedidoLinea): number | null {
  const marcaKey = foldEquipoName(linea.marca);
  const modelo = foldEquipoName(linea.equipo);
  const priceOf = (item: EquipoASIC): number | null => {
    const n = Number(item.precioUSD);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const exact = equipos.filter(
    (item) => foldEquipoName(item.marcaEquipo) === marcaKey && foldEquipoName(item.modelo) === modelo
  );
  const ranked = [...exact].sort(
    (a, b) => Number(Boolean(b.marketplaceVisible)) - Number(Boolean(a.marketplaceVisible))
  );
  for (const item of ranked) {
    const price = priceOf(item);
    if (price != null) return price;
  }
  if (!modelo) return null;
  for (const item of equipos) {
    if (foldEquipoName(item.modelo) !== modelo) continue;
    const price = priceOf(item);
    if (price != null) return price;
  }
  return null;
}

function ventaPrecioOperacion(
  pedido: AsicPedido,
  equipos: EquipoASIC[]
): { total: number; partes: Array<{ unit: number; nombre: string }> } | null {
  if (pedido.tipo !== "compra") return null;
  const lineas = asicPedidoLineas(pedido);
  let total = 0;
  const partes: Array<{ unit: number; nombre: string }> = [];
  for (const linea of lineas) {
    const unit = equipoCatalogoPrecio(equipos, linea);
    if (unit == null) return null;
    const qty = Math.max(1, Number(linea.cantidad) || 1);
    total += unit * qty;
    const nombre = [linea.marca, linea.equipo].filter(Boolean).join(" · ") || linea.equipo;
    if (!partes.some((parte) => parte.unit === unit && parte.nombre === nombre)) {
      partes.push({ unit, nombre });
    }
  }
  return { total, partes };
}

function facturaCredito(doc: AsicBillingDoc): boolean {
  return doc.type === "Factura" && doc.documentContext !== "comprobante-pago" && doc.documentContext !== "garantia-ande" && doc.documentContext !== "recibo-parcial";
}

function ventaDocumento(
  pedido: AsicPedido,
  invoices: AsicBillingDoc[]
): { invoice: AsicBillingDoc; receipt: AsicBillingDoc | null } | null {
  if (pedido.tipo !== "compra") return null;
  const facturas = invoices.filter(facturaCredito);
  const numero = String(pedido.etapas.documentos?.numeroFactura || pedido.facturaNumero || "")
    .trim()
    .toUpperCase()
    .replace(/^FACTURA\s+/, "");
  const byId = pedido.facturaId ? facturas.find((doc) => Number(doc.id) === Number(pedido.facturaId)) : undefined;
  const byNumber = numero ? facturas.find((doc) => doc.number.trim().toUpperCase() === numero) : undefined;
  const invoice = byNumber || byId;
  if (!invoice) return null;
  const savedReceipt = String(pedido.etapas.documentos?.numeroRecibo || "").trim().toUpperCase();
  const receipt =
    invoices.find((doc) => {
      if (doc.type !== "Recibo") return false;
      if (savedReceipt && doc.number.trim().toUpperCase() === savedReceipt) return true;
      if (doc.relatedInvoiceNumber && doc.relatedInvoiceNumber.trim().toUpperCase() === invoice.number.trim().toUpperCase()) return true;
      return doc.relatedInvoiceId != null && Number(doc.relatedInvoiceId) === invoice.id;
    }) ?? null;
  return { invoice, receipt };
}

function DocumentosVinculo({
  pedido,
  facturas,
  garantias,
  state,
}: {
  pedido: AsicPedido;
  facturas: AsicBillingDoc[];
  garantias: AsicPedidoGarantiaDoc[];
  state: NonNullable<AsicPedido["etapas"]["documentos"]>;
}) {
  const linked = ventaDocumento(
    {
      ...pedido,
      etapas: { ...pedido.etapas, documentos: state },
    },
    facturas
  );
  const factura = linked?.invoice;
  const recibo = linked?.receipt;
  const titular = state.titularFactura || factura?.clientName || "";
  const garantiaNumero = String(state.numeroGarantia ?? "").trim();
  const garantia = garantias.find((doc) => doc.number.trim().toUpperCase() === garantiaNumero.toUpperCase());
  const garantiaTotal = state.valorGarantiaUsd ?? garantia?.total;
  return (
    <div className="asic-stage-docs">
      <article className="asic-stage-doc">
        <span>Factura</span>
        <strong>{state.numeroFactura || factura?.number || "Sin factura"}</strong>
        <em>
          {factura ? formatUsd(factura.total) : "Total del documento"}
          {titular ? ` · ${titular}` : ""}
        </em>
      </article>
      <article className={`asic-stage-doc${recibo || state.numeroRecibo ? "" : " is-pending"}`}>
        <span>Recibo</span>
        <strong>{state.numeroRecibo || recibo?.number || "Pendiente"}</strong>
        <em>
          {recibo
            ? `${formatUsd(recibo.total)}${recibo.clientName ? ` · ${recibo.clientName}` : ""}`
            : "Se vincula el recibo de esta factura"}
        </em>
      </article>
      <article className={`asic-stage-doc${garantiaNumero ? "" : " is-pending"}`}>
        <span>Garantía</span>
        <strong>{garantiaNumero || "Pendiente"}</strong>
        <em>
          {garantiaTotal != null && Number.isFinite(garantiaTotal)
            ? formatUsd(garantiaTotal)
            : "Elegí un recibo de garantía emitido"}
          {garantia?.clientName ? ` · ${garantia.clientName}` : ""}
        </em>
      </article>
    </div>
  );
}

function pedidoEquipoImage(marca: string, equipo: string, equipos: EquipoASIC[]): string {
  const marcaKey = foldEquipoName(marca);
  const modelo = foldEquipoName(equipo);
  const hit =
    equipos.find((item) => foldEquipoName(item.marcaEquipo) === marcaKey && foldEquipoName(item.modelo) === modelo) ??
    equipos.find((item) => modelo && foldEquipoName(item.modelo) === modelo) ??
    equipos.find((item) => modelo && foldEquipoName(`${item.marcaEquipo} ${item.modelo}`).includes(modelo));
  const explicit = normalizeMarketplaceImageSrc(hit?.marketplaceImageSrc ?? "");
  if (explicit && !/^data:/i.test(explicit)) return explicit;
  const local = defaultAsicShelfImageSrc(marca || hit?.marcaEquipo || "", equipo || hit?.modelo || "");
  if (local) return local;
  if (!hit?.id) return "";
  return resolveShelfDisplayImageSrc({
    id: hit.id,
    imageSrc: "",
    brand: hit.marcaEquipo,
    model: hit.modelo,
  });
}

function EquipoCell({
  linea,
  equipos,
  vendedor,
  tieneComision,
  comisionUsd,
}: {
  linea: AsicPedidoLinea;
  equipos: EquipoASIC[];
  vendedor?: string;
  tieneComision?: boolean;
  comisionUsd?: number | null;
}) {
  const resolved = pedidoEquipoImage(linea.marca, linea.equipo, equipos);
  const [src, setSrc] = useState(resolved);
  useEffect(() => setSrc(resolved), [resolved]);
  const total = Math.max(1, linea.cantidad || 1);
  const shown = Math.min(total, 6);
  const extra = total - shown;
  const label = [linea.marca, linea.equipo, linea.procesador].filter(Boolean).join(" · ") || linea.equipo;
  return (
    <div className="asic-equipo">
      <div className="asic-equipo-photos">
        {src ? (
          Array.from({ length: shown }, (_, index) => (
            <img
              key={index}
              src={src}
              alt={index === 0 ? `${total} ${linea.equipo || "ASIC"}` : ""}
              onError={() => {
                const fallback = defaultAsicShelfImageSrc(linea.marca, linea.equipo);
                setSrc((current) => (fallback && current !== fallback ? fallback : ""));
              }}
            />
          ))
        ) : (
          <span className="asic-equipo-fallback" aria-hidden="true">
            <i className="bi bi-cpu" />
          </span>
        )}
        {extra > 0 ? <span className="asic-equipo-more">+{extra}</span> : null}
      </div>
      <div>
        <strong>{label}</strong>
        {vendedor ? (
          <div className="text-muted small">
            {vendedor}
            {tieneComision
              ? ` · comisión ${Number(comisionUsd ?? 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
              : " · sin comisión"}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ExtraLineaEditor({
  equipos,
  draft,
  canWrite,
  onChange,
  onRemove,
  onError,
  onEquipos,
}: {
  equipos: EquipoASIC[];
  draft: LineaDraft;
  canWrite: boolean;
  onChange: (next: LineaDraft) => void;
  onRemove: () => void;
  onError: (message: string | null) => void;
  onEquipos: (updater: (prev: EquipoASIC[]) => EquipoASIC[]) => void;
}) {
  const modeloOptions = useMemo(() => modeloOptionsFor(equipos, draft.marca), [equipos, draft.marca]);

  return (
    <div className="asic-op-extra">
      <div className="asic-op-extra-head">
        <strong>Otro equipo de esta operación</strong>
        <button type="button" className="asic-pedidos-ghost" onClick={onRemove}>
          Quitar
        </button>
      </div>
      <div className="asic-pedidos-form">
        <label>
          Cantidad
          <input
            value={draft.cantidad}
            onChange={(e) => onChange({ ...draft, cantidad: e.target.value })}
            required
            inputMode="numeric"
            min={1}
          />
        </label>
        <div>
          <span className="asic-pedidos-label">Marca</span>
          <AsicCotizadorCatalogSelect
            tipo="marca"
            value={draft.marca}
            labelId={`asic-pedido-extra-marca-${draft.uid}`}
            onChange={(value) => {
              const current = modeloOptions.find((item) => item.key === draft.equipoKey);
              const reset = Boolean(current?.marca && value && current.marca.toLowerCase() !== value.trim().toLowerCase());
              onChange({
                ...draft,
                marca: value,
                equipoKey: reset ? "" : draft.equipoKey,
                procesador: reset ? "" : draft.procesador,
              });
            }}
            placeholder="Seleccionar marca"
            searchPlaceholder="Buscar marca…"
            addLabel="Agregar nueva marca"
            newTitle="Nueva marca"
            allowCreate={canWrite}
            onError={onError}
          />
        </div>
        <PedidoModeloProcesadorFields
          equipos={equipos}
          marca={draft.marca}
          equipoKey={draft.equipoKey}
          procesador={draft.procesador}
          canWrite={canWrite}
          idPrefix={`asic-pedido-extra-${draft.uid}`}
          onError={onError}
          onEquipos={onEquipos}
          onChange={({ equipoKey, procesador, marca }) =>
            onChange({
              ...draft,
              equipoKey,
              procesador,
              marca: marca || draft.marca,
            })
          }
        />
      </div>
    </div>
  );
}

function OperacionMasEquipos({
  pedido,
  busy,
  onRun,
}: {
  pedido: AsicPedido;
  busy: boolean;
  onRun: (task: () => Promise<AsicPedido>) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [equipos, setEquipos] = useState<EquipoASIC[]>([]);
  const [draft, setDraft] = useState<LineaDraft>(() => emptyLineaDraft());
  const [localErr, setLocalErr] = useState<string | null>(null);
  const count = pedido.lineas?.length ?? 0;
  const prevCount = useRef(count);

  useEffect(() => {
    if (count > prevCount.current) {
      setOpen(false);
      setDraft(emptyLineaDraft());
      setLocalErr(null);
    }
    prevCount.current = count;
  }, [count]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void getEquipos()
      .then((r) => {
        if (!cancelled) setEquipos(Array.isArray(r.items) ? r.items : []);
      })
      .catch(() => {
        if (!cancelled) setEquipos([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) {
    return (
      <div className="mb-3">
        <button type="button" className="asic-pedidos-ghost" onClick={() => setOpen(true)}>
          Agregar otro equipo a esta operación
        </button>
      </div>
    );
  }

  return (
    <form
      className="asic-pedidos-card mb-3"
      onSubmit={(e) => {
        e.preventDefault();
        const linea = draftToLinea(equipos, draft);
        if (!linea) {
          setLocalErr("Completá marca, modelo, procesador y cantidad.");
          return;
        }
        setLocalErr(null);
        void onRun(() => updateAsicPedido(pedido.id, { lineas: [...(pedido.lineas ?? []), linea] }).then((r) => r.pedido));
      }}
    >
      {localErr ? <div className="asic-pedidos-error">{localErr}</div> : null}
      <ExtraLineaEditor
        equipos={equipos}
        draft={draft}
        canWrite
        onChange={setDraft}
        onRemove={() => {
          setOpen(false);
          setLocalErr(null);
        }}
        onError={setLocalErr}
        onEquipos={setEquipos}
      />
      <button type="submit" className="asic-pedidos-primary" disabled={busy}>
        {busy ? "Guardando…" : "Sumar a esta operación"}
      </button>
    </form>
  );
}

function OperacionMark({ cerrado }: { cerrado: boolean }) {
  return (
    <span className={`asic-operacion${cerrado ? " is-closed" : " is-open"}`}>
      <span className="asic-operacion-mark" aria-hidden="true">
        <i className={`bi ${cerrado ? "bi-check-lg" : "bi-clock"}`} />
      </span>
      <em>{cerrado ? "Finalizada" : "Pendiente"}</em>
    </span>
  );
}

function EtapaStatus({ pedido }: { pedido: AsicPedido }) {
  const stages = asicPedidoStagesFor(pedido);
  const etapa = pedido.etapaActual;
  const done = etapa === "completo";
  const waiting = etapa === "dinero";
  const step = etapa === "completo" ? stages.length : Math.max(1, stages.indexOf(etapa) + 1);
  const icon = etapa === "completo" ? "bi-check-lg" : etapa === "dinero" ? "bi-hourglass-split" : asicPedidoStageIcon(etapa, pedido.origen);
  return (
    <span className={`asic-etapa${waiting ? " is-wait" : ""}${done ? " is-done" : ""}`}>
      <span className="asic-etapa-mark" aria-hidden="true">
        <i className={`bi ${icon}`} />
      </span>
      <span>
        <strong>{asicPedidoEtapaLabel(pedido)}</strong>
        <em>{waiting ? `Aún no ingresó · etapa ${step} de ${stages.length}` : done ? "Proceso cerrado" : `Etapa ${step} de ${stages.length}`}</em>
      </span>
    </span>
  );
}

function asicPedidoStageIcon(key: AsicPedidoStageKey, origen: AsicPedidoOrigen): string {
  switch (key) {
    case "contrato":
      return "bi-pen";
    case "documentos":
      return "bi-receipt";
    case "dinero":
      return "bi-cash-coin";
    case "pedido":
      return "bi-box-seam";
    case "pago_proveedor":
      return "bi-credit-card";
    case "envio":
      return origen === "china" ? "bi-airplane" : "bi-truck";
    case "aduana_llegada":
      return "bi-building";
    case "aduana_salida":
      return "bi-box-arrow-right";
    case "camino_ayolas":
      return "bi-geo-alt";
    case "llegada_dc":
      return "bi-houses";
    case "instalado":
      return "bi-cpu";
    case "rep_solicitud":
      return "bi-ticket-perforated";
    case "rep_envio_taller":
      return "bi-truck";
    case "rep_diagnostico":
      return "bi-clipboard2-pulse";
    case "rep_cotizacion":
      return "bi-file-earmark-text";
    case "rep_precio_cliente":
      return "bi-tag";
    case "rep_aceptacion":
      return "bi-check-circle";
    case "rep_factura":
      return "bi-receipt";
    case "rep_recibo":
      return "bi-cash-coin";
    case "rep_reparar":
      return "bi-tools";
    case "rep_reparado":
      return "bi-patch-check";
    case "rep_envio_ayolas":
      return "bi-signpost-2";
    case "rep_encendido":
      return "bi-lightning-charge";
  }
}

function asicPedidoStageShort(key: AsicPedidoStageKey): string {
  switch (key) {
    case "contrato":
      return "Contrato";
    case "documentos":
      return "Factura";
    case "dinero":
      return "Dinero";
    case "pedido":
      return "Pedido";
    case "pago_proveedor":
      return "Pago";
    case "envio":
      return "Envío";
    case "aduana_llegada":
      return "Aduana";
    case "aduana_salida":
      return "Salida";
    case "camino_ayolas":
      return "Ayolas";
    case "llegada_dc":
      return "Llegada";
    case "instalado":
      return "Instalado";
    case "rep_solicitud":
      return "Apertura";
    case "rep_envio_taller":
      return "Taller";
    case "rep_diagnostico":
      return "Diagnóstico";
    case "rep_cotizacion":
      return "Cotización";
    case "rep_precio_cliente":
      return "Precio";
    case "rep_aceptacion":
      return "Acepta";
    case "rep_factura":
      return "Factura";
    case "rep_recibo":
      return "Recibo";
    case "rep_reparar":
      return "Reparar";
    case "rep_reparado":
      return "Reparado";
    case "rep_envio_ayolas":
      return "Ayolas";
    case "rep_encendido":
      return "Encendido";
  }
}

const CHINA_STAR = "0,-1 0.225,-0.309 0.951,-0.309 0.363,0.118 0.588,0.809 0,0.382 -0.588,0.809 -0.363,0.118 -0.951,-0.309 -0.225,-0.309";

function RepairMark() {
  return (
    <span className="asic-pedidos-repair" title="Reparación" role="img" aria-label="Reparación">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
        />
      </svg>
    </span>
  );
}

function FlagChina() {
  return (
    <svg className="asic-pedidos-flag" viewBox="0 0 30 20" aria-hidden="true">
      <rect width="30" height="20" fill="#de2910" />
      <g fill="#ffde00">
        <polygon points={CHINA_STAR} transform="translate(5 5) scale(3)" />
        <polygon points={CHINA_STAR} transform="translate(10 2) rotate(23)" />
        <polygon points={CHINA_STAR} transform="translate(12 4) rotate(46)" />
        <polygon points={CHINA_STAR} transform="translate(12 7) rotate(-22)" />
        <polygon points={CHINA_STAR} transform="translate(10 9) rotate(-46)" />
      </g>
    </svg>
  );
}

function FlagParaguay() {
  return (
    <svg className="asic-pedidos-flag" viewBox="0 0 30 18" aria-hidden="true">
      <rect width="30" height="6" fill="#d52b1e" />
      <rect y="6" width="30" height="6" fill="#fff" />
      <rect y="12" width="30" height="6" fill="#0038a8" />
    </svg>
  );
}

function FlagUruguay() {
  const stripes = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  return (
    <svg className="asic-pedidos-flag" viewBox="0 0 30 18" aria-hidden="true">
      {stripes.map((index) => (
        <rect key={index} y={index * 2} width="30" height="2" fill={index % 2 === 0 ? "#fff" : "#0038a8"} />
      ))}
      <rect width="11" height="10" fill="#fff" />
      <circle cx="5.5" cy="5" r="2.2" fill="#f5c518" />
    </svg>
  );
}

function UsdtMark() {
  return (
    <svg className="asic-pedidos-coin" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#26A17B" />
      <path
        fill="#fff"
        d="M13.2 10.4c2.3.1 3.6.5 3.6.5v1.6s-1.3-.4-3.6-.5v2.4c2.6.1 4.5.7 4.5.7v1.6s-1.9-.6-4.5-.8V18h-2.2v-2.1c-2.6.2-4.5.8-4.5.8v-1.6s1.9-.6 4.5-.7v-2.4c-2.3.1-3.6.5-3.6.5V10.9s1.3-.4 3.6-.5V8.6H7.6V7h8.8v1.6h-3.2v1.8z"
      />
    </svg>
  );
}

function UsdcMark() {
  return (
    <svg className="asic-pedidos-coin" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#2775CA" />
      <circle cx="12" cy="12" r="6.2" fill="none" stroke="#fff" strokeWidth="1.6" />
      <path fill="#fff" d="M11.1 6.2h1.8v1.5h1.5v1.6h-1.5v5.4h-1.8V9.3H9.6V7.7h1.5V6.2z" />
    </svg>
  );
}

function MedioDineroLabel({ medio }: { medio: Exclude<AsicPedidoMedioDinero, "binance"> }) {
  if (medio === "banco_py") {
    return (
      <strong className="asic-pedidos-medio">
        Banco en <FlagParaguay />
      </strong>
    );
  }
  if (medio === "banco_uy") {
    return (
      <strong className="asic-pedidos-medio">
        Banco en <FlagUruguay />
      </strong>
    );
  }
  if (medio === "usdt_binance") {
    return (
      <strong className="asic-pedidos-medio">
        USDT en Binance <UsdtMark />
      </strong>
    );
  }
  return (
    <strong className="asic-pedidos-medio">
      USDC en Binance <UsdcMark />
    </strong>
  );
}

function contratoClientLabel(client: HostingClientOption): string {
  const name = `${client.name.trim()}${client.name2?.trim() ? ` ${client.name2.trim()}` : ""}`.trim();
  const code = client.code.trim();
  if (code && name) return `${code} — ${name}`;
  return name || code;
}

function billingDocOptionLabel(doc: Pick<AsicBillingDoc, "number" | "clientName" | "date" | "total">): string {
  const iso = asicBillingDateToIso(doc.date);
  const date = iso ? formatAsicPedidoFecha(iso) : "";
  const money = Number.isFinite(doc.total) && doc.total !== 0 ? formatUsd(doc.total) : "";
  return [doc.number, doc.clientName, date, money].filter(Boolean).join(" · ");
}

function receiptMatchesInvoice(doc: AsicBillingDoc, invoiceNumber: string, invoiceId?: number): boolean {
  const related = String(doc.relatedInvoiceNumber ?? "").trim().toUpperCase();
  if (invoiceNumber && related === invoiceNumber.trim().toUpperCase()) return true;
  return invoiceId != null && Number(doc.relatedInvoiceId) === Number(invoiceId);
}

function billingDocOptions(
  suggested: AsicPedidoBillingHit[],
  others: AsicPedidoBillingHit[],
  selectedNumber: string
): Array<{ label: string; docs: AsicBillingDoc[] }> {
  const suggestedDocs = suggested.map((hit) => hit.invoice);
  const otherDocs = others.slice(0, 80).map((hit) => hit.invoice);
  const known = new Set([...suggestedDocs, ...otherDocs].map((doc) => doc.number));
  const selected = selectedNumber.trim();
  const extra =
    selected && !known.has(selected)
      ? [{ id: -1, number: selected, type: "Factura", clientName: "", date: "", total: 0 }]
      : [];
  const groups: Array<{ label: string; docs: AsicBillingDoc[] }> = [];
  if (suggestedDocs.length || extra.length) groups.push({ label: "De este cliente", docs: [...extra, ...suggestedDocs] });
  if (otherDocs.length) groups.push({ label: "Otras facturas", docs: otherDocs });
  return groups;
}

function receiptOptionGroups(
  receipts: AsicBillingDoc[],
  invoiceNumber: string,
  invoiceId: number | undefined,
  cliente: string,
  selectedNumber: string
): Array<{ label: string; docs: AsicBillingDoc[] }> {
  const party = cliente.replace(/^[A-Za-z0-9]+\s*-\s*/, "").trim() || cliente;
  const linked = receipts.filter((doc) => receiptMatchesInvoice(doc, invoiceNumber, invoiceId));
  const linkedNumbers = new Set(linked.map((doc) => doc.number.toUpperCase()));
  const ofClient = receipts.filter(
    (doc) => !linkedNumbers.has(doc.number.toUpperCase()) && sameBillingParty(doc.clientName, party)
  );
  const clientNumbers = new Set(ofClient.map((doc) => doc.number.toUpperCase()));
  const rest = receipts
    .filter((doc) => !linkedNumbers.has(doc.number.toUpperCase()) && !clientNumbers.has(doc.number.toUpperCase()))
    .slice(0, 40);
  const known = new Set([...linked, ...ofClient, ...rest].map((doc) => doc.number.toUpperCase()));
  const selected = selectedNumber.trim();
  const extra =
    selected && !known.has(selected.toUpperCase())
      ? [{ id: -1, number: selected, type: "Recibo", clientName: "", date: "", total: 0 }]
      : [];
  const groups: Array<{ label: string; docs: AsicBillingDoc[] }> = [];
  const factura = invoiceNumber.trim();
  if (linked.length || extra.length) {
    groups.push({ label: factura ? `De la factura ${factura}` : "Recibo elegido", docs: [...extra, ...linked] });
  }
  if (ofClient.length) groups.push({ label: "Del cliente", docs: ofClient });
  if (rest.length) groups.push({ label: "Otros recibos", docs: rest });
  return groups;
}

function StageForm({
  pedido,
  stage,
  saved,
  busy,
  canAddClient,
  onError,
  onSubmit,
  onCancel,
  onLinkInvoice,
}: {
  pedido: AsicPedido;
  stage: AsicPedidoStageKey;
  saved?: AsicPedidoStageState;
  busy: boolean;
  canAddClient: boolean;
  onError: (message: string | null) => void;
  onCancel?: () => void;
  onLinkInvoice?: (hit: AsicPedidoBillingHit) => void;
  onSubmit: (body: {
    fecha: string;
    notas: string;
    modoCobro?: AsicPedidoModoCobro;
    numeroFactura?: string;
    numeroRecibo?: string;
    numeroComprobante?: string;
    titularFactura?: string;
    numeroGarantia?: string;
    valorGarantiaUsd?: number;
    medioDinero?: AsicPedidoMedioDinero;
    referencia?: string;
    firmadoNombre?: string;
    firmadoClientId?: number;
    montoUsd?: number;
    costoUsd?: number;
    saltarAduana?: boolean;
  }) => void;
}) {
  const [fecha, setFecha] = useState(todayISO);
  const [notas, setNotas] = useState("");
  const [modo, setModo] = useState<AsicPedidoModoCobro>("factura_recibo");
  const [numeroFactura, setNumeroFactura] = useState("");
  const [numeroRecibo, setNumeroRecibo] = useState("");
  const [numeroComprobante, setNumeroComprobante] = useState("");
  const [titularFactura, setTitularFactura] = useState("");
  const [numeroGarantia, setNumeroGarantia] = useState("");
  const [valorGarantia, setValorGarantia] = useState<number | null>(null);
  const [garantiaSuggested, setGarantiaSuggested] = useState<AsicPedidoGarantiaDoc[]>([]);
  const [garantiaOthers, setGarantiaOthers] = useState<AsicPedidoGarantiaDoc[]>([]);
  const [garantiaState, setGarantiaState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [billingSuggested, setBillingSuggested] = useState<AsicPedidoBillingHit[]>([]);
  const [billingOthers, setBillingOthers] = useState<AsicPedidoBillingHit[]>([]);
  const [billingQuery, setBillingQuery] = useState("");
  const [billingVouchers, setBillingVouchers] = useState<AsicPedidoBillingHit["invoice"][]>([]);
  const [billingReceipts, setBillingReceipts] = useState<AsicBillingDoc[]>([]);
  const [billingDetalle, setBillingDetalle] = useState<Record<number, string>>({});
  const [billingState, setBillingState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const didAutoLink = useRef(false);
  const onLinkRef = useRef(onLinkInvoice);
  onLinkRef.current = onLinkInvoice;
  const [medio, setMedio] = useState<AsicPedidoMedioDinero>("banco_py");
  const [referencia, setReferencia] = useState("");
  const [contratoRefs, setContratoRefs] = useState<string[]>([]);
  const [contactos, setContactos] = useState<string[]>([]);
  const [nuevoContacto, setNuevoContacto] = useState("");
  const [nuevaReferencia, setNuevaReferencia] = useState("");
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [firmadoClientId, setFirmadoClientId] = useState(0);
  const [contratoClients, setContratoClients] = useState<HostingClientOption[]>([]);
  const [monto, setMonto] = useState("");
  const [costo, setCosto] = useState("");

  useEffect(() => {
    setFecha(saved?.fecha || todayISO());
    setNotas(saved?.notas ?? "");
    setModo(saved?.modoCobro ?? "factura_recibo");
    setNumeroFactura(saved?.numeroFactura ?? "");
    setNumeroRecibo(saved?.numeroRecibo ?? "");
    setNumeroComprobante(saved?.numeroComprobante ?? "");
    setTitularFactura(saved?.titularFactura ?? "");
    setNumeroGarantia(saved?.numeroGarantia ?? "");
    setValorGarantia(saved?.valorGarantiaUsd ?? null);
    setGarantiaSuggested([]);
    setGarantiaOthers([]);
    setGarantiaState("idle");
    setBillingSuggested([]);
    setBillingOthers([]);
    setBillingQuery("");
    setBillingVouchers([]);
    setBillingReceipts([]);
    setBillingDetalle({});
    setBillingState("idle");
    didAutoLink.current = false;
    setMedio(saved?.medioDinero ?? "banco_py");
    setReferencia(
      saved?.referencia ??
        (stage === "documentos"
          ? String(pedido.etapas.contrato?.referencia ?? "").trim()
          : stage === "rep_envio_taller"
            ? String(pedido.etapas.rep_envio_taller?.referencia || pedido.etapas.rep_solicitud?.referencia || "").trim()
            : stage === "rep_cotizacion"
              ? String(
                  pedido.etapas.rep_cotizacion?.referencia ||
                    pedido.etapas.rep_envio_taller?.referencia ||
                    pedido.etapas.rep_solicitud?.referencia ||
                    ""
                ).trim()
              : "")
    );
    setNuevoContacto("");
    setFirmadoClientId(saved?.firmadoClientId ?? 0);
    setMonto(saved?.montoUsd != null ? String(saved.montoUsd) : "");
    setCosto(saved?.costoUsd != null ? String(saved.costoUsd) : "");
  }, [stage, pedido.id, saved, pedido.etapas.contrato?.referencia, pedido.etapas.rep_solicitud?.referencia, pedido.etapas.rep_envio_taller?.referencia, pedido.etapas.rep_cotizacion?.referencia]);

  useEffect(() => {
    const needsRefs = stage === "contrato" || stage === "documentos";
    const needsContacto = stage === "rep_envio_taller" || stage === "pedido";
    if (!needsRefs && !needsContacto) return;
    let cancelled = false;
    void listAsicPedidoCatalogo()
      .then((r) => {
        if (cancelled) return;
        if (needsRefs) setContratoRefs(Array.isArray(r.contratoRefs) ? r.contratoRefs : []);
        if (needsContacto) setContactos(Array.isArray(r.contactos) ? r.contactos : []);
      })
      .catch(() => {
        if (cancelled) return;
        if (needsRefs) setContratoRefs([]);
        if (needsContacto) setContactos([]);
      });
    if (stage !== "contrato") {
      return () => {
        cancelled = true;
      };
    }
    void getClients()
      .then((r) => {
        if (cancelled) return;
        const options = ((r.clients ?? []) as Client[])
          .filter((client) => !isClienteTiendaOnline(client))
          .map((client) => ({
            id: Number(client.id),
            code: String(client.code ?? "").trim(),
            name: String(client.name ?? "").trim(),
            name2: String(client.name2 ?? "").trim(),
          }))
          .filter((client) => Number.isFinite(client.id) && client.id > 0);
        options.sort((a, b) => contratoClientLabel(a).localeCompare(contratoClientLabel(b), "es", { sensitivity: "base" }));
        setContratoClients(options);
      })
      .catch(() => {
        if (!cancelled) setContratoClients([]);
      });
    return () => {
      cancelled = true;
    };
  }, [stage]);

  const referenciaOptions = useMemo(() => {
    const extra = String(pedido.etapas.contrato?.referencia ?? "").trim();
    const items = [...contratoRefs];
    if (extra && !items.some((item) => item.trim().toLocaleLowerCase("es") === extra.toLocaleLowerCase("es"))) {
      items.push(extra);
    }
    return items.sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
  }, [contratoRefs, pedido.etapas.contrato?.referencia]);

  const saveContratoRef = async (): Promise<boolean> => {
    const nombre = nuevaReferencia.trim().replace(/\s+/g, " ");
    if (!nombre) return false;
    setCatalogBusy(true);
    onError(null);
    try {
      const saved = await createAsicPedidoCatalogo("contrato_ref", nombre);
      const key = saved.nombre.trim().toLocaleLowerCase("es");
      setContratoRefs((prev) => {
        const without = prev.filter((item) => item.trim().toLocaleLowerCase("es") !== key);
        return [...without, saved.nombre].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
      });
      setReferencia(saved.nombre);
      setNuevaReferencia("");
      return true;
    } catch (e) {
      onError(errorText(e));
      return false;
    } finally {
      setCatalogBusy(false);
    }
  };

  const saveContacto = async (): Promise<boolean> => {
    const nombre = nuevoContacto.trim().replace(/\s+/g, " ");
    if (!nombre) return false;
    setCatalogBusy(true);
    onError(null);
    try {
      const saved = await createAsicPedidoCatalogo("contacto", nombre);
      const key = saved.nombre.trim().toLocaleLowerCase("es");
      setContactos((prev) => {
        const without = prev.filter((item) => item.trim().toLocaleLowerCase("es") !== key);
        return [...without, saved.nombre].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
      });
      setReferencia(saved.nombre);
      setNuevoContacto("");
      return true;
    } catch (e) {
      onError(errorText(e));
      return false;
    } finally {
      setCatalogBusy(false);
    }
  };

  const applyCredit = useCallback((hit: AsicPedidoBillingHit, persist = false) => {
    setModo("factura_recibo");
    setNumeroFactura(hit.invoice.number);
    setNumeroRecibo(hit.receipt?.number ?? "");
    setTitularFactura(hit.invoice.clientName);
    const iso = asicBillingDateToIso(hit.invoice.date);
    if (iso) setFecha(iso);
    if (persist) onLinkRef.current?.(hit);
  }, []);

  const applyVoucher = useCallback((doc: AsicPedidoBillingHit["invoice"]) => {
    setModo("comprobante_previo");
    setNumeroComprobante(doc.number);
    setTitularFactura(doc.clientName);
    const iso = asicBillingDateToIso(doc.date);
    if (iso) setFecha(iso);
  }, []);

  const applyGarantia = useCallback((doc: AsicPedidoGarantiaDoc) => {
    setNumeroGarantia(doc.number);
    setValorGarantia(Math.abs(Number(doc.total) || 0));
  }, []);

  useEffect(() => {
    if (stage !== "documentos" && stage !== "rep_factura" && stage !== "rep_recibo") return;
    let cancelled = false;
    setBillingState("loading");
    void (async () => {
      try {
        const [clientsRes, invoicesRes] = await Promise.all([
          getClients(),
          getInvoices({ source: "asic" }),
        ]);
        if (cancelled) return;
        const clients = (clientsRes.clients ?? []).filter((client) => !isClienteTiendaOnline(client));
        const invoices = (invoicesRes.invoices ?? []).map((row) => ({
          id: Number(row.id),
          number: String(row.number ?? ""),
          type: String(row.type ?? ""),
          clientName: String(row.clientName ?? ""),
          date: String(row.date ?? ""),
          total: Number(row.total) || 0,
          relatedInvoiceId: row.relatedInvoiceId,
          relatedInvoiceNumber: row.relatedInvoiceNumber,
          documentContext: row.documentContext,
        }));
        const matched = matchAsicPedidoBilling({
          cliente: pedido.cliente,
          clientId: pedido.clientId,
          clients,
          invoices,
          extraLabels: [pedido.etapas.contrato?.referencia ?? ""],
        });
        if (cancelled) return;
        setBillingSuggested(matched.suggested);
        setBillingOthers(matched.others);
        setBillingVouchers(matched.vouchers);
        const recibos = invoices
          .filter((doc) => doc.type === "Recibo")
          .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
        setBillingReceipts(recibos);
        setBillingState("ready");
        if (saved) return;
        if (stage === "rep_recibo") {
          const number = String(pedido.etapas.rep_factura?.numeroFactura || pedido.facturaNumero || "").trim().toUpperCase();
          const hit = [...matched.suggested, ...matched.others].find((item) => item.invoice.number.toUpperCase() === number);
          const linked = recibos.filter((doc) => receiptMatchesInvoice(doc, number, hit?.invoice.id));
          if (linked.length === 1 && linked[0]) setNumeroRecibo(linked[0].number);
          return;
        }
        if (stage === "rep_factura") {
          const savedInvoice = [...matched.suggested, ...matched.others].find(
            (hit) => hit.invoice.number.toUpperCase() === String(pedido.facturaNumero ?? "").trim().toUpperCase()
          );
          if (!didAutoLink.current && savedInvoice) {
            didAutoLink.current = true;
            applyCredit(savedInvoice, false);
          } else if (!didAutoLink.current && matched.suggested.length === 1) {
            didAutoLink.current = true;
            applyCredit(matched.suggested[0]!, true);
          }
          return;
        }
        const linkedInvoice = [...matched.suggested, ...matched.others].find(
          (hit) => hit.invoice.number.toUpperCase() === String(pedido.facturaNumero ?? "").trim().toUpperCase()
        );
        if (!didAutoLink.current && linkedInvoice) {
          didAutoLink.current = true;
          applyCredit(linkedInvoice, false);
        } else if (!didAutoLink.current && matched.suggested.length === 1) {
          didAutoLink.current = true;
          applyCredit(matched.suggested[0]!, true);
        } else if (!didAutoLink.current && matched.suggested.length === 0 && matched.vouchers.length === 1) {
          didAutoLink.current = true;
          applyVoucher(matched.vouchers[0]!);
        }
        const previewIds = [...matched.suggested, ...matched.others].slice(0, 12).map((hit) => hit.invoice.id);
        if (previewIds.length === 0) return;
        const details = await Promise.all(
          previewIds.map(async (id) => {
            try {
              const res = await getInvoiceById(id);
              const lines = (res.invoice.items ?? [])
                .map((item) => String(item.service ?? "").trim())
                .filter(Boolean)
                .slice(0, 3);
              return [id, lines.join(" · ")] as const;
            } catch {
              return [id, ""] as const;
            }
          })
        );
        if (cancelled) return;
        setBillingDetalle(Object.fromEntries(details.filter(([, text]) => text)));
      } catch {
        if (!cancelled) setBillingState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [stage, pedido.id, pedido.cliente, pedido.clientId, pedido.facturaNumero, pedido.etapas.contrato?.referencia, applyCredit, applyVoucher]);

  useEffect(() => {
    if (stage !== "documentos") return;
    let cancelled = false;
    setGarantiaState("loading");
    void (async () => {
      try {
        const [clientsRes, garantiasRes] = await Promise.all([getClients(), listAsicPedidoGarantias()]);
        if (cancelled) return;
        const clients = (clientsRes.clients ?? []).filter((client) => !isClienteTiendaOnline(client));
        const matched = matchAsicPedidoGarantias({
          cliente: pedido.cliente,
          clientId: pedido.clientId,
          clients,
          garantias: garantiasRes.garantias ?? [],
          extraLabels: [pedido.etapas.contrato?.referencia ?? "", pedido.facturaTitular ?? "", referencia],
        });
        if (cancelled) return;
        setGarantiaSuggested(matched.suggested);
        setGarantiaOthers(matched.others);
        setGarantiaState("ready");
      } catch {
        if (!cancelled) setGarantiaState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [stage, pedido.id, pedido.cliente, pedido.clientId, pedido.facturaTitular, pedido.etapas.contrato?.referencia, referencia]);

  const referenciaLabel =
    stage === "pedido"
      ? pedido.origen === "china"
        ? "Referencia del pedido a China"
        : "Referencia del pedido al proveedor"
      : stage === "pago_proveedor"
        ? "Referencia del pago"
        : stage === "envio"
          ? "Tracking o referencia de envío"
          : stage === "aduana_salida"
            ? "Referencia del despacho"
            : stage === "rep_envio_taller"
              ? "Referencia del envío a Asunción"
              : stage === "rep_envio_ayolas"
                ? "Referencia del envío a Ayolas"
                : stage === "rep_cotizacion"
                  ? "Referencia de la cotización"
                  : "Referencia";

  const submit = () => {
    onError(null);
    const montoUsd = monto.trim() ? Number(monto.replace(",", ".")) : undefined;
    const costoUsd = costo.trim() ? Number(costo.replace(",", ".")) : undefined;
    if (monto.trim() && !Number.isFinite(montoUsd)) {
      onError(stage === "rep_cotizacion" ? "El precio de reparación tiene que ser un número." : "El monto tiene que ser un número.");
      return;
    }
    if (stage === "pedido" && pedido.origen === "china" && (montoUsd == null || !Number.isFinite(montoUsd))) {
      onError("Indicá el monto que se paga a China.");
      return;
    }
    if (costo.trim() && !Number.isFinite(costoUsd)) {
      onError("El costo tiene que ser un número.");
      return;
    }
    const firmado = stage === "contrato" ? contratoClients.find((client) => client.id === firmadoClientId) : undefined;
    if (stage === "contrato" && !firmado) {
      onError("Indicá a nombre de quién se firmó el contrato.");
      return;
    }
    if (stage === "rep_factura" && !numeroFactura.trim()) {
      onError("Elegí la factura crédito de la reparación.");
      return;
    }
    if (stage === "rep_recibo" && !numeroRecibo.trim()) {
      onError("Indicá el número del recibo de pago.");
      return;
    }
    onSubmit({
      fecha,
      notas: notas.trim(),
      ...(firmado ? { firmadoClientId: firmado.id, firmadoNombre: contratoClientLabel(firmado) } : {}),
      ...(stage === "documentos"
        ? {
            modoCobro: modo,
            numeroFactura,
            numeroRecibo,
            numeroComprobante,
            titularFactura,
            ...(numeroGarantia
              ? { numeroGarantia, ...(valorGarantia != null ? { valorGarantiaUsd: valorGarantia } : {}) }
              : {}),
          }
        : {}),
      ...(stage === "rep_factura"
        ? {
            modoCobro: "factura_recibo" as const,
            numeroFactura,
            titularFactura,
          }
        : {}),
      ...(stage === "rep_recibo"
        ? {
            numeroRecibo,
            numeroFactura: pedido.etapas.rep_factura?.numeroFactura || pedido.facturaNumero || "",
          }
        : {}),
      ...(stage === "dinero" ? { medioDinero: medio } : {}),
      ...(referencia.trim() &&
      (!stage.startsWith("rep_") || stage === "rep_envio_taller" || stage === "rep_cotizacion")
        ? { referencia: referencia.trim() }
        : {}),
      ...(montoUsd != null ? { montoUsd } : {}),
      ...(stage === "rep_cotizacion" && costoUsd != null ? { costoUsd } : {}),
    });
  };

  return (
    <div className="asic-pedidos-stage">
      {stage === "documentos" ? (
        <div className="asic-pedidos-choice">
          <button type="button" className={modo === "factura_recibo" ? "is-on" : ""} onClick={() => setModo("factura_recibo")}>
            <strong>Factura crédito + recibo</strong>
            <span>Se toma la factura ya emitida y el recibo del pago.</span>
          </button>
          <button type="button" className={modo === "comprobante_previo" ? "is-on" : ""} onClick={() => setModo("comprobante_previo")}>
            <strong>Comprobante de pago</strong>
            <span>El cliente paga antes de generar la factura.</span>
          </button>
        </div>
      ) : null}

      {stage === "documentos" && modo === "factura_recibo" ? (
        <BillingDocList
          state={billingState}
          suggested={billingSuggested}
          others={billingOthers}
          query={billingQuery}
          onQuery={setBillingQuery}
          selectedNumber={numeroFactura}
          detalle={billingDetalle}
          onPick={(hit) => applyCredit(hit, true)}
        />
      ) : null}

      {stage === "documentos" && modo === "factura_recibo" && numeroFactura ? (
        <BillingReceiptMenu
          state={billingState}
          receipts={billingReceipts}
          invoiceNumber={numeroFactura}
          invoiceId={
            [...billingSuggested, ...billingOthers].find((hit) => hit.invoice.number === numeroFactura)?.invoice.id
          }
          cliente={pedido.cliente}
          selectedNumber={numeroRecibo}
          onPick={(doc) => setNumeroRecibo(doc.number)}
        />
      ) : null}

      {stage === "documentos" && modo === "factura_recibo" && numeroFactura && !numeroGarantia ? (
        <aside className="asic-track-alert">
          <p className="asic-track-alert-kicker">Garantía</p>
          <p className="asic-track-alert-title">Elegí el recibo emitido</p>
          <p className="asic-track-alert-text">
            {numeroFactura} quedó conectada{titularFactura ? ` (${titularFactura})` : ""}. El total de la garantía sale del recibo que elijas abajo.
          </p>
        </aside>
      ) : null}

      {stage === "documentos" && modo === "comprobante_previo" ? (
        <BillingVoucherMenu
          state={billingState}
          docs={billingVouchers}
          selectedNumber={numeroComprobante}
          onPick={applyVoucher}
        />
      ) : null}

      {stage === "documentos" ? (
        <GarantiaDocMenu
          state={garantiaState}
          suggested={garantiaSuggested}
          others={garantiaOthers}
          selectedNumber={numeroGarantia}
          onPick={applyGarantia}
        />
      ) : null}

      {stage === "rep_recibo" ? (
        <p className="asic-pedidos-doc-note">
          Factura crédito {pedido.etapas.rep_factura?.numeroFactura || pedido.facturaNumero || "todavía no vinculada"}. Elegí el recibo de esa factura.
        </p>
      ) : null}

      {stage === "dinero" ? (
        <div className="asic-pedidos-choice">
          {(["banco_py", "banco_uy", "usdt_binance", "usdc_binance"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className={medio === key ? "is-on" : ""}
              aria-label={asicPedidoMedioLabel(key)}
              onClick={() => setMedio(key)}
            >
              <MedioDineroLabel medio={key} />
            </button>
          ))}
        </div>
      ) : null}

      <div className={`asic-pedidos-form${stage.startsWith("rep_") ? " is-compact" : ""}`}>
        {stage === "contrato" ? (
          <div className="span-2">
            <span className="asic-pedidos-label">A nombre de quién se firmó</span>
            <HostingClientSelect
              value={firmadoClientId}
              clients={contratoClients}
              canAdd={canAddClient}
              placeholder="Elegí un cliente de hosting o ASIC"
              onChange={setFirmadoClientId}
              onClientCreated={(created) => {
                setContratoClients((prev) => {
                  if (prev.some((client) => client.id === created.id)) return prev;
                  return [...prev, created].sort((a, b) =>
                    contratoClientLabel(a).localeCompare(contratoClientLabel(b), "es", { sensitivity: "base" })
                  );
                });
              }}
            />
          </div>
        ) : null}
        {!saved && (stage === "dinero" || (stage.startsWith("rep_") && stage !== "rep_solicitud" && stage !== "rep_reparado" && stage !== "rep_encendido")) ? null : (
          <label>
            {stage === "rep_reparado"
              ? "Fecha de reparación 100%"
              : stage === "rep_encendido"
                ? "Fecha de encendido en el datacenter"
                : "Fecha"}
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
          </label>
        )}
        {stage === "rep_factura" ? (
          <label>
            Número de factura
            <select
              value={numeroFactura}
              disabled={billingState === "loading" || billingState === "idle"}
              onChange={(e) => {
                const hit = [...billingSuggested, ...billingOthers].find((item) => item.invoice.number === e.target.value);
                if (hit) applyCredit(hit, true);
                else setNumeroFactura("");
              }}
            >
              <option value="">
                {billingState === "error" ? "No se pudieron leer las facturas" : billingState === "ready" ? "Elegí la factura crédito" : "Buscando facturas…"}
              </option>
              {billingDocOptions(billingSuggested, billingOthers, numeroFactura).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.docs.map((doc) => (
                    <option key={doc.id} value={doc.number}>
                      {billingDocOptionLabel(doc)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ) : null}
        {stage === "rep_recibo" ? (
          <label>
            Número de recibo
            <select
              value={numeroRecibo}
              disabled={billingState === "loading" || billingState === "idle"}
              onChange={(e) => {
                const doc = billingReceipts.find((item) => item.number === e.target.value);
                setNumeroRecibo(e.target.value);
                const iso = doc ? asicBillingDateToIso(doc.date) : "";
                if (iso) setFecha(iso);
              }}
            >
              <option value="">
                {billingState === "error" ? "No se pudieron leer los recibos" : billingState === "ready" ? "Elegí el recibo" : "Buscando recibos…"}
              </option>
              {receiptOptionGroups(
                billingReceipts,
                pedido.etapas.rep_factura?.numeroFactura || pedido.facturaNumero || "",
                [...billingSuggested, ...billingOthers].find(
                  (item) =>
                    item.invoice.number.toUpperCase() ===
                    String(pedido.etapas.rep_factura?.numeroFactura || pedido.facturaNumero || "").trim().toUpperCase()
                )?.invoice.id,
                pedido.cliente,
                numeroRecibo
              ).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.docs.map((doc) => (
                    <option key={`${doc.id}-${doc.number}`} value={doc.number}>
                      {billingDocOptionLabel(doc)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ) : null}
        {stage === "rep_envio_taller" || stage === "pedido" ? (
          <ContactoField
            label={stage === "pedido" ? referenciaLabel : "Referencia del envío a Asunción"}
            value={referencia}
            options={contactos}
            draft={nuevoContacto}
            busy={catalogBusy}
            emptyLabel={stage === "pedido" ? "Elegí una referencia" : "Elegí un contacto"}
            draftPlaceholder={stage === "pedido" ? "Nueva referencia" : "Nuevo contacto"}
            emptyList={stage === "pedido" ? "Todavía no hay referencias guardadas." : "Todavía no hay contactos guardados."}
            onChange={setReferencia}
            onDraft={setNuevoContacto}
            onAdd={saveContacto}
          />
        ) : stage.startsWith("rep_") || stage === "dinero" ? null : (
        <label>
          {referenciaLabel}
          {stage === "contrato" || stage === "documentos" ? (
            <ContratoRefField
              value={referencia}
              options={referenciaOptions}
              draft={nuevaReferencia}
              busy={catalogBusy}
              onChange={setReferencia}
              onDraft={setNuevaReferencia}
              onAdd={saveContratoRef}
            />
          ) : (
            <input value={referencia} onChange={(e) => setReferencia(e.target.value)} />
          )}
        </label>
        )}
        {stage === "rep_cotizacion" ? (
          <>
            <label>
              Costo de reparación (USD)
              <input value={costo} onChange={(e) => setCosto(e.target.value)} inputMode="decimal" placeholder="Opcional" />
            </label>
            <label>
              Precio de reparación al cliente (USD)
              <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="Opcional" />
            </label>
            <label>
              Referencia de la cotización
              <input value={referencia} onChange={(e) => setReferencia(e.target.value)} />
            </label>
          </>
        ) : stage === "rep_precio_cliente" ? (
          <label>
            Precio al cliente (USD)
            <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" />
          </label>
        ) : stage === "pedido" && pedido.origen === "china" ? (
          <label>
            Monto del pago (USD)
            <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" required />
          </label>
        ) : stage === "pago_proveedor" ? (
          <label>
            Monto USD
            <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="Opcional" />
          </label>
        ) : null}
        <label className="span-2">
          Notas
          <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={stage.startsWith("rep_") ? 1 : 2} />
        </label>
      </div>

      <div className="asic-pedidos-actions">
        <button type="button" className="asic-pedidos-primary" disabled={busy || !fecha} onClick={submit}>
          {busy ? "Guardando…" : saved ? "Guardar cambios" : "Confirmar etapa"}
        </button>
        {saved && onCancel ? (
          <button type="button" className="asic-pedidos-ghost" disabled={busy} onClick={onCancel}>
            Cancelar
          </button>
        ) : null}
        {!saved && stage === "aduana_llegada" && pedido.origen === "paraguay" ? (
          <button
            type="button"
            className="asic-pedidos-ghost"
            disabled={busy}
            onClick={() => onSubmit({ saltarAduana: true, fecha, notas: "" })}
          >
            Este pedido no pasa por aduana
          </button>
        ) : null}
      </div>
      {pedido.etapas.contrato?.fecha && stage !== "contrato" ? (
        <p className="text-muted small mb-0">
          Contrato firmado el {formatAsicPedidoFecha(pedido.etapas.contrato.fecha)}.
        </p>
      ) : null}
    </div>
  );
}

function formatUsd(value: number): string {
  return `${Math.abs(Number(value) || 0).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USD`;
}

function BillingDocButton({
  hit,
  selectedNumber,
  detalle,
  onPick,
}: {
  hit: AsicPedidoBillingHit;
  selectedNumber: string;
  detalle: Record<number, string>;
  onPick: (hit: AsicPedidoBillingHit) => void;
}) {
  return (
    <button
      type="button"
      className={selectedNumber === hit.invoice.number ? "is-on" : ""}
      onClick={() => onPick(hit)}
    >
      <strong>
        {hit.invoice.number} · {hit.invoice.clientName}
      </strong>
      <span>
        {hit.invoice.date} · {formatUsd(hit.invoice.total)}
        {hit.receipt ? ` · Recibo ${hit.receipt.number}` : " · Sin recibo"}
      </span>
      <span>{hit.reason}</span>
      {detalle[hit.invoice.id] ? <span>{detalle[hit.invoice.id]}</span> : null}
    </button>
  );
}

function ContactoField({
  label,
  value,
  options,
  draft,
  busy,
  emptyLabel = "Elegí un contacto",
  draftPlaceholder = "Nuevo contacto",
  emptyList = "Todavía no hay contactos guardados.",
  onChange,
  onDraft,
  onAdd,
}: {
  label: string;
  value: string;
  options: string[];
  draft: string;
  busy: boolean;
  emptyLabel?: string;
  draftPlaceholder?: string;
  emptyList?: string;
  onChange: (value: string) => void;
  onDraft: (value: string) => void;
  onAdd: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const canonical = options.find((item) => item.trim().toLocaleLowerCase("es") === value.trim().toLocaleLowerCase("es"));
  const selected = canonical || value;
  const items = value && !canonical ? [value, ...options] : options;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  return (
    <div className="asic-pedidos-contacto">
      <span className="asic-pedidos-label">{label}</span>
      <div className="asic-pedidos-docmenu" ref={rootRef}>
        <button
          type="button"
          className={`asic-pedidos-docmenu-trigger${selected ? " is-on" : " is-empty"}`}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <strong>{selected || emptyLabel}</strong>
          <span className="asic-pedidos-docmenu-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
        </button>
        {open ? (
          <div className="asic-pedidos-docs asic-pedidos-docmenu-panel">
            <button
              type="button"
              className={selected ? "" : "is-on"}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              <strong>{emptyLabel}</strong>
            </button>
            {items.map((item) => (
              <button
                key={item}
                type="button"
                className={selected === item ? "is-on" : ""}
                onClick={() => {
                  onChange(item);
                  setOpen(false);
                }}
              >
                <strong>{item}</strong>
              </button>
            ))}
            {items.length === 0 ? <p className="asic-pedidos-doc-note">{emptyList}</p> : null}
            <div className="asic-pedidos-addline asic-pedidos-addline--in-menu">
              <input
                value={draft}
                onChange={(e) => onDraft(e.target.value)}
                maxLength={200}
                placeholder={draftPlaceholder}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || busy || !draft.trim()) return;
                  e.preventDefault();
                  void onAdd().then((saved) => {
                    if (saved) setOpen(false);
                  });
                }}
              />
              <button
                type="button"
                className="asic-pedidos-ghost"
                disabled={busy || !draft.trim()}
                onClick={() => {
                  void onAdd().then((saved) => {
                    if (saved) setOpen(false);
                  });
                }}
              >
                Agregar
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ContratoRefField({
  value,
  options,
  draft,
  busy,
  emptyLabel = "Elegí una referencia",
  onChange,
  onDraft,
  onAdd,
}: {
  value: string;
  options: string[];
  draft: string;
  busy: boolean;
  emptyLabel?: string;
  onChange: (value: string) => void;
  onDraft: (value: string) => void;
  onAdd: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  return (
    <div className="asic-pedidos-docmenu" ref={rootRef}>
      <button
        type="button"
        className={`asic-pedidos-docmenu-trigger${value ? " is-on" : " is-empty"}`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <strong>{value || emptyLabel}</strong>
        <span className="asic-pedidos-docmenu-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open ? (
        <div className="asic-pedidos-docs asic-pedidos-docmenu-panel">
          <button
            type="button"
            className={value ? "" : "is-on"}
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
          >
            <strong>{emptyLabel}</strong>
          </button>
          {options.map((item) => (
            <button
              key={item}
              type="button"
              className={value === item ? "is-on" : ""}
              onClick={() => {
                onChange(item);
                setOpen(false);
              }}
            >
              <strong>{item}</strong>
            </button>
          ))}
          {options.length === 0 ? <p className="asic-pedidos-doc-note">Todavía no hay referencias guardadas.</p> : null}
          <div className="asic-pedidos-addline asic-pedidos-addline--in-menu">
            <input
              value={draft}
              onChange={(e) => onDraft(e.target.value)}
              maxLength={200}
              placeholder="Agregar nueva referencia"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || busy || !draft.trim()) return;
                e.preventDefault();
                void onAdd().then((saved) => {
                  if (saved) setOpen(false);
                });
              }}
            />
            <button
              type="button"
              className="asic-pedidos-ghost"
              disabled={busy || !draft.trim()}
              onClick={() => {
                void onAdd().then((saved) => {
                  if (saved) setOpen(false);
                });
              }}
            >
              Agregar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BillingVoucherMenu({
  state,
  docs,
  selectedNumber,
  onPick,
}: {
  state: "idle" | "loading" | "ready" | "error";
  docs: AsicPedidoBillingHit["invoice"][];
  selectedNumber: string;
  onPick: (doc: AsicPedidoBillingHit["invoice"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  if (state === "loading" || state === "idle") {
    return <p className="asic-pedidos-doc-note">Buscando comprobantes de pago…</p>;
  }
  if (state === "error") {
    return <p className="asic-pedidos-doc-note">No se pudieron leer los comprobantes de pago.</p>;
  }
  const q = query.trim().toLowerCase();
  const visible = docs.filter((doc) => `${doc.number} ${doc.clientName}`.toLowerCase().includes(q));
  const selected = docs.find((doc) => doc.number === selectedNumber);
  return (
    <div className="asic-pedidos-docmenu" ref={rootRef}>
      <p className="asic-pedidos-doc-note">Elegí el comprobante de pago ya emitido para esta operación.</p>
      <button
        type="button"
        className={`asic-pedidos-docmenu-trigger${selected ? " is-on" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {selected ? (
          <span>
            <strong>
              {selected.number} · {selected.clientName}
            </strong>
            <span>
              {selected.date} · {formatUsd(selected.total)}
            </span>
          </span>
        ) : (
          <strong>Elegir comprobante de pago</strong>
        )}
        <span className="asic-pedidos-docmenu-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open ? (
        <div className="asic-pedidos-docs asic-pedidos-docmenu-panel">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por número o cliente"
            autoFocus
          />
          {visible.map((doc) => (
            <button
              key={doc.id}
              type="button"
              className={selectedNumber === doc.number ? "is-on" : ""}
              onClick={() => {
                onPick(doc);
                setOpen(false);
              }}
            >
              <strong>
                {doc.number} · {doc.clientName}
              </strong>
              <span>
                {doc.date} · {formatUsd(doc.total)}
              </span>
            </button>
          ))}
          {visible.length === 0 ? <p className="asic-pedidos-doc-note">No hay un comprobante de pago con ese dato.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function GarantiaDocMenu({
  state,
  suggested,
  others,
  selectedNumber,
  onPick,
}: {
  state: "idle" | "loading" | "ready" | "error";
  suggested: AsicPedidoGarantiaDoc[];
  others: AsicPedidoGarantiaDoc[];
  selectedNumber: string;
  onPick: (doc: AsicPedidoGarantiaDoc) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  if (state === "loading" || state === "idle") {
    return <p className="asic-pedidos-doc-note">Buscando comprobantes de garantía…</p>;
  }
  if (state === "error") {
    return <p className="asic-pedidos-doc-note">No se pudieron leer los comprobantes de garantía.</p>;
  }
  const q = query.trim().toLowerCase();
  const matches = (doc: AsicPedidoGarantiaDoc) => `${doc.number} ${doc.clientName} ${doc.detalle ?? ""}`.toLowerCase().includes(q);
  const visibleSuggested = q ? suggested.filter(matches) : suggested;
  const filteredOthers = q ? others.filter(matches) : others;
  const visibleOthers = q ? filteredOthers : filteredOthers.slice(0, 40);
  const selected = [...suggested, ...others].find((doc) => doc.number === selectedNumber);
  return (
    <div className="asic-pedidos-docmenu" ref={rootRef}>
      <p className="asic-pedidos-doc-note">
        Recibos ya emitidos en Garantías. Elegí el de esta operación: el total de ese recibo queda vinculado acá.
      </p>
      <button
        type="button"
        className={`asic-pedidos-docmenu-trigger${selected ? " is-on" : " is-empty"}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {selected ? (
          <span>
            <strong>
              {selected.number} · {selected.clientName}
            </strong>
            <span>
              Total {formatUsd(selected.total)}
              {selected.date ? ` · ${selected.date}` : ""}
            </span>
          </span>
        ) : (
          <strong>Elegir recibo de garantía</strong>
        )}
        <span className="asic-pedidos-docmenu-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {selected ? <p className="asic-pedidos-garantia-valor">Total vinculado: {formatUsd(selected.total)}</p> : (
        <p className="asic-pedidos-doc-note">Si el recibo todavía no se emitió, podés confirmar la etapa. El total se agrega cuando lo elijas.</p>
      )}
      {open ? (
        <div className="asic-pedidos-docs asic-pedidos-docmenu-panel">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar recibo por número, cliente o equipo"
            autoFocus
          />
          {[
            { label: "De este cliente", docs: visibleSuggested },
            { label: "Otros recibos emitidos", docs: visibleOthers },
          ].map((group) =>
            group.docs.length ? (
              <div key={group.label} className="asic-precio-docgroup">
                <span>{group.label}</span>
                {group.docs.map((doc) => (
                  <button
                    key={doc.number}
                    type="button"
                    className={selectedNumber === doc.number ? "is-on" : ""}
                    onClick={() => {
                      onPick(doc);
                      setOpen(false);
                    }}
                  >
                    <strong>
                      {doc.number} · {formatUsd(doc.total)}
                    </strong>
                    <span>
                      {doc.clientName}
                      {doc.date ? ` · ${doc.date}` : ""}
                    </span>
                    {doc.detalle ? <span>{doc.detalle}</span> : null}
                  </button>
                ))}
              </div>
            ) : null
          )}
          {visibleSuggested.length === 0 && visibleOthers.length === 0 ? (
            <p className="asic-pedidos-doc-note">No hay un recibo de garantía emitido con ese dato.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function BillingReceiptMenu({
  state,
  receipts,
  invoiceNumber,
  invoiceId,
  cliente,
  selectedNumber,
  onPick,
}: {
  state: "idle" | "loading" | "ready" | "error";
  receipts: AsicBillingDoc[];
  invoiceNumber: string;
  invoiceId?: number;
  cliente: string;
  selectedNumber: string;
  onPick: (doc: AsicBillingDoc) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  if (state === "loading" || state === "idle") {
    return <p className="asic-pedidos-doc-note">Buscando el recibo de la factura…</p>;
  }
  if (state === "error") {
    return <p className="asic-pedidos-doc-note">No se pudieron leer los recibos.</p>;
  }
  const q = query.trim().toLowerCase();
  const groups = receiptOptionGroups(receipts, invoiceNumber, invoiceId, cliente, selectedNumber)
    .map((group) => ({
      ...group,
      docs: group.docs.filter((doc) => !q || `${doc.number} ${doc.clientName}`.toLowerCase().includes(q)),
    }))
    .filter((group) => group.docs.length > 0);
  const selected = receipts.find((doc) => doc.number === selectedNumber);
  return (
    <div className="asic-pedidos-docmenu" ref={rootRef}>
      <p className="asic-pedidos-doc-note">
        Recibo de {invoiceNumber}. Si todavía no está emitido, podés confirmar la etapa y se suma cuando exista.
      </p>
      <button
        type="button"
        className={`asic-pedidos-docmenu-trigger${selected ? " is-on" : " is-empty"}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {selected ? (
          <span>
            <strong>
              {selected.number} · {selected.clientName}
            </strong>
            <span>
              {selected.date ? `${selected.date} · ` : ""}
              {formatUsd(selected.total)}
            </span>
          </span>
        ) : (
          <strong>Elegir recibo</strong>
        )}
        <span className="asic-pedidos-docmenu-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open ? (
        <div className="asic-pedidos-docs asic-pedidos-docmenu-panel">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar recibo por número o cliente" autoFocus />
          {groups.map((group) => (
            <div key={group.label} className="asic-precio-docgroup">
              <span>{group.label}</span>
              {group.docs.map((doc) => (
                <button
                  key={`${doc.id}-${doc.number}`}
                  type="button"
                  className={selectedNumber === doc.number ? "is-on" : ""}
                  onClick={() => {
                    onPick(doc);
                    setOpen(false);
                  }}
                >
                  <strong>
                    {doc.number} · {formatUsd(doc.total)}
                  </strong>
                  <span>
                    {doc.clientName}
                    {doc.date ? ` · ${doc.date}` : ""}
                  </span>
                </button>
              ))}
            </div>
          ))}
          {groups.length === 0 ? <p className="asic-pedidos-doc-note">No hay un recibo con ese dato.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function BillingDocList({
  state,
  suggested,
  others,
  query,
  onQuery,
  selectedNumber,
  detalle,
  onPick,
}: {
  state: "idle" | "loading" | "ready" | "error";
  suggested: AsicPedidoBillingHit[];
  others: AsicPedidoBillingHit[];
  query: string;
  onQuery: (value: string) => void;
  selectedNumber: string;
  detalle: Record<number, string>;
  onPick: (hit: AsicPedidoBillingHit) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  if (state === "loading" || state === "idle") {
    return <p className="asic-pedidos-doc-note">Buscando facturas crédito…</p>;
  }
  if (state === "error") {
    return <p className="asic-pedidos-doc-note">No se pudieron leer las facturas. Podés cargar el número a mano.</p>;
  }
  const q = query.trim().toLowerCase();
  const matches = (hit: AsicPedidoBillingHit) =>
    `${hit.invoice.number} ${hit.invoice.clientName}`.toLowerCase().includes(q);
  const visibleSuggested = q ? suggested.filter(matches) : suggested;
  const filteredOthers = q ? others.filter(matches) : others;
  const visibleOthers = q ? filteredOthers : filteredOthers.slice(0, 30);
  const selected = [...suggested, ...others].find((hit) => hit.invoice.number === selectedNumber);
  return (
    <div className="asic-pedidos-docmenu" ref={rootRef}>
      <p className="asic-pedidos-doc-note">
        Elegí la factura crédito de esta operación, aunque esté a nombre de la empresa. El recibo de esa factura se vincula debajo.
      </p>
      <button
        type="button"
        className={`asic-pedidos-docmenu-trigger${selected ? " is-on" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {selected ? (
          <span>
            <strong>
              {selected.invoice.number} · {selected.invoice.clientName}
            </strong>
            <span>
              {selected.invoice.date} · {formatUsd(selected.invoice.total)}
              {selected.receipt ? ` · Recibo ${selected.receipt.number}` : " · Sin recibo"}
            </span>
          </span>
        ) : (
          <strong>Elegir factura crédito</strong>
        )}
        <span className="asic-pedidos-docmenu-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open ? (
        <div className="asic-pedidos-docs asic-pedidos-docmenu-panel">
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Buscar por número o cliente, por ejemplo F100352"
            autoFocus
          />
          {visibleSuggested.map((hit) => (
            <BillingDocButton
              key={hit.invoice.id}
              hit={hit}
              selectedNumber={selectedNumber}
              detalle={detalle}
              onPick={(picked) => {
                onPick(picked);
                setOpen(false);
              }}
            />
          ))}
          {visibleOthers.map((hit) => (
            <BillingDocButton
              key={hit.invoice.id}
              hit={hit}
              selectedNumber={selectedNumber}
              detalle={detalle}
              onPick={(picked) => {
                onPick(picked);
                setOpen(false);
              }}
            />
          ))}
          {visibleSuggested.length === 0 && visibleOthers.length === 0 ? (
            <p className="asic-pedidos-doc-note">No hay una factura crédito con ese dato.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
