import { Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { canUserAccessNavPath } from "../lib/sgiNavigation";
import { sgiHome } from "../lib/marketplacePaths.js";
import "../styles/agentes-hashrate.css";

const PATH = "/gestion-administrativa/agentes-hashrate";

/** Oficina 3D de agentes. Gemini se llama solo desde el servidor, con la sesión del SGI. */
export function AgentesHashratePage() {
  const { user, loading } = useAuth();
  if (!loading && !user) return <Navigate to="/login" replace />;
  if (!loading && user && !canUserAccessNavPath(user, PATH)) {
    return <Navigate to={sgiHome()} replace />;
  }

  return (
    <div className="agentes-hashrate">
      <iframe
        key={user?.id ?? "anon"}
        className="agentes-hashrate-frame"
        title="Oficina de agentes Hashrate"
        src="/agentes-oficina/index.html"
      />
    </div>
  );
}
