import { Link, Navigate } from "react-router-dom";
import { sgiHome } from "../lib/marketplacePaths.js";
import { PageHeader } from "../components/PageHeader";
import { useAuth } from "../contexts/AuthContext";
import { canUserAccessNavPath } from "../lib/sgiNavigation";
import "../styles/facturacion.css";

type HubItem = {
  to: string;
  icon: string;
  label: string;
  desc: string;
};

const hubItems: readonly HubItem[] = [
  {
    to: "/gestion-administrativa/seguridad",
    icon: "bi-shield-lock",
    label: "Seguridad del sitio",
    desc: "Avisa intentos de intrusión y fallas de protección del sitio",
  },
  {
    to: "/gestion-administrativa/cobros-pendientes",
    icon: "bi-cash-coin",
    label: "Todos los Cobros Pendientes",
    desc: "Saldo por cobrar unificado: Hosting, ASIC y todo lo que sigue pendiente de cobro",
  },
  {
    to: "/hosting",
    icon: "bi-hdd-network",
    label: "Servicios de Hosting",
    desc: "Información de facturación de servicios de hosting",
  },
  {
    to: "/gestion-administrativa/agentes-facturacion-hosting",
    icon: "bi-robot",
    label: "Agentes Facturación de Hosting",
    desc: "Borradores a mes vencido por equipos, energía y días del mes; el administrador autoriza cada factura",
  },
  {
    to: "/asic",
    icon: "bi-cpu",
    label: "Equipos ASIC",
    desc: "Información de facturación de equipos de minería ASIC",
  },
  {
    to: "/gestion-financiera",
    icon: "bi-cash-stack",
    label: "Gestión Financiera",
    desc: "Reportes, cuentas por cliente y operaciones de cambio (USDT/USD)",
  },
  {
    to: "/gestion-administrativa/cambio-usdt",
    icon: "bi-currency-bitcoin",
    label: "Servicios de Cambio USDT",
    desc: "Clientes exclusivos de cambio USDT/USD y acceso a operaciones de cambio",
  },
  {
    to: "/gestion-administrativa/nuevos-leads",
    icon: "bi-person-plus-fill",
    label: "Nuevos Leads",
    desc: "Registro de potenciales compradores de equipos ASIC y exportación de contactos",
  },
  {
    to: "/gestion-administrativa/leads-base",
    icon: "bi-database-fill",
    label: "Leads Base",
    desc: "Consulta de todos los leads en POTENCIALES CLIENTES",
  },
  {
    to: "/gestion-administrativa/garantias-ande-clientes",
    icon: "bi-shield-check",
    label: "Garantías ANDE (Clientes)",
    desc: "Registro de garantías ANDE en USD por cliente de hosting y equipo ASIC",
  },
  {
    to: "/gestion-administrativa/valores-garantias-asic",
    icon: "bi-lightning-charge-fill",
    label: "Valores de garantías ASIC",
    desc: "Valores de garantía en USD por marca, modelo y procesador, según el consumo de energía de cada máquina",
  },
  {
    to: "/gestion-administrativa/noticias",
    icon: "bi-newspaper",
    label: "NOTICIAS",
    desc: "Sala de redacción: bot que captura e historializa cripto, BTC, alts, USA, Uruguay e inversiones",
  },
  {
    to: "/gestion-administrativa/mercados",
    icon: "bi-graph-up-arrow",
    label: "TradingView+",
    desc: "Monitor profesional BTC: velas en vivo, confluencia y señal de compra/venta",
  },
  {
    to: "/gestion-administrativa/comunicacion",
    icon: "bi-broadcast-pin",
    label: "Comunicación",
    desc: "Bot de Telegram para comunicar operaciones de la granja de minería (energía, mantenimiento, hashrate)",
  },
  {
    to: "/gestion-administrativa/agentes-hashrate",
    icon: "bi-people-fill",
    label: "Agentes Hashrate",
    desc: "Oficina de agentes: marketing, ventas, atención, mercado, operaciones, finanzas y control",
  },
];

export function GestionAdministrativaPage() {
  const { user } = useAuth();
  const visible = hubItems.filter((item) => canUserAccessNavPath(user, item.to));

  if (!user || visible.length === 0) {
    return <Navigate to={sgiHome()} replace />;
  }

  return (
    <div className="fact-page">
      <div className="container">
        <PageHeader title="Gestión Administrativa — HRS GROUP S.A." />

        <div className="hrs-card sgi-hub-card p-4">
          <p className="text-muted small mb-3">
            Área interna corporativa: Hosting, Equipos ASIC y Gestión Financiera (mismo estilo de tarjetas que en el resto del
            SGI).
          </p>
          <div className="reportes-grid">
            {visible.map((item) => (
              <Link key={item.to} to={item.to} className="reportes-card mineria-hub-card">
                <div className="reportes-card-icon">
                  <i className={`bi ${item.icon}`} aria-hidden />
                </div>
                <h3 className="reportes-card-title">{item.label}</h3>
                <p className="reportes-card-desc">{item.desc}</p>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
