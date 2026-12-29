import { AppProvider, useApp, useRoute } from './store.jsx';
import Layout from './components/Layout.jsx';
import Auth from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Trade from './pages/Trade.jsx';
import Wallet from './pages/Wallet.jsx';
import History from './pages/History.jsx';
import Cards from './pages/Cards.jsx';
import Send from './pages/Send.jsx';
import Pay from './pages/Pay.jsx';

const PAGES = { dashboard: Dashboard, trade: Trade, wallet: Wallet, send: Send, pay: Pay, history: History, cards: Cards };

function Router() {
  const { user } = useApp();
  const route = useRoute();
  if (user === undefined) return <div className="empty" style={{ paddingTop: 120 }}>Cargando…</div>;
  if (!user) return <Auth />;
  const [page] = route.split('?');
  const Page = PAGES[page] || Dashboard;
  return <Layout route={page}><Page /></Layout>;
}

export default function App() {
  return <AppProvider><Router /></AppProvider>;
}
