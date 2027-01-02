/* Puente de la oficina: sesión del SGI + Gemini en el servidor. La clave nunca llega al navegador. */
(function () {
  const TOKEN_KEY = "hrs_facturacion_token";
  const STORE_KEY = "hashrate-oficina-sgi";

  function apiBase() {
    const h = location.hostname;
    if (h === "localhost" || h === "127.0.0.1") {
      const port = "8080";
      return "http://" + h + ":" + port;
    }
    return "";
  }

  function token() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function headers() {
    const h = { "Content-Type": "application/json" };
    const t = token();
    if (t) h.Authorization = "Bearer " + t;
    return h;
  }

  async function api(path, opts) {
    const res = await fetch(apiBase() + path, {
      credentials: "include",
      ...opts,
      headers: { ...headers(), ...(opts && opts.headers) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data && data.error && data.error.code;
      const message = (data && data.error && data.error.message) || "No se pudo hablar con el servidor.";
      const err = { code: code || (res.status === 401 ? "session_expired" : res.status === 429 ? "rate_limited" : "api"), message };
      throw err;
    }
    return data;
  }

  function readStore() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    } catch {
      return null;
    }
  }

  function writeStore(next) {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  }

  const listeners = new Set();
  function notify() {
    listeners.forEach((fn) => fn());
  }

  async function seedIfNeeded() {
    let store = readStore();
    if (store && store["estado/manual"] && store["estado/mercado"]) return store;
    let texto = "";
    try {
      texto = await fetch("manual.txt", { cache: "no-store" }).then((r) => r.text());
    } catch {
      texto = "";
    }
    store = store || {};
    if (!store["estado/manual"]) store["estado/manual"] = { texto: texto, at: Date.now() };
    if (!store["estado/mercado"]) {
      store["estado/mercado"] = {
        btc: 48888,
        eh: 928.7,
        dif: 126.67,
        recompensa: 3.159,
        fuente: "mempool.space",
        at: 1798641016000,
      };
    }
    writeStore(store);
    return store;
  }

  const db = {
    doc(path) {
      return {
        onSnapshot(cb) {
          const fire = () => {
            const store = readStore() || {};
            cb({
              id: path.split("/").pop(),
              exists: path in store,
              data: () => store[path],
            });
          };
          listeners.add(fire);
          queueMicrotask(fire);
          return () => listeners.delete(fire);
        },
        async set(value) {
          const store = readStore() || {};
          store[path] = value;
          writeStore(store);
          notify();
        },
        async update(value) {
          const store = readStore() || {};
          if (!store[path]) throw { code: "not_found" };
          store[path] = { ...store[path], ...value };
          writeStore(store);
          notify();
        },
        async delete() {
          const store = readStore() || {};
          delete store[path];
          writeStore(store);
          notify();
        },
      };
    },
    collection(prefix) {
      const apiCol = {
        orderBy() {
          return apiCol;
        },
        limit() {
          return apiCol;
        },
        onSnapshot(cb) {
          const fire = () => {
            const store = readStore() || {};
            const docs = Object.keys(store)
              .filter((k) => k.startsWith(prefix + "/"))
              .sort((a, b) => (store[b].creado || 0) - (store[a].creado || 0))
              .map((k) => ({
                id: k.split("/").pop(),
                exists: true,
                data: () => store[k],
              }));
            cb({ docs });
          };
          listeners.add(fire);
          queueMicrotask(fire);
          return () => listeners.delete(fire);
        },
      };
      return apiCol;
    },
  };

  function normalizeInput(input) {
    if (typeof input === "string") return [{ role: "user", content: input }];
    return (input || []).map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
    }));
  }

  async function sample(input, opts) {
    opts = opts || {};
    const body = {
      messages: normalizeInput(input),
      json: false,
      tools: Boolean(opts.tools && opts.tools.length),
      market: window.__sgiMarket || null,
    };
    const store = readStore() || {};
    body.market = store["estado/mercado"] || null;
    const data = await api("/api/agentes-hashrate/generate", {
      method: "POST",
      body: JSON.stringify(body),
      signal: opts.signal,
    });
    const text = String(data.text || "");
    if (opts.onText) opts.onText({ text: text, delta: text });
    if (!text.trim()) throw { code: "empty_completion" };
    return { text: text, truncated: Boolean(data.truncated), sources: Array.isArray(data.sources) ? data.sources : [] };
  }

  sample.json = async function (input, opts) {
    opts = opts || {};
    const data = await api("/api/agentes-hashrate/generate", {
      method: "POST",
      body: JSON.stringify({
        messages: normalizeInput(input),
        json: true,
        tools: false,
        market: window.__sgiMarket || null,
      }),
      signal: opts.signal,
    });
    const text = String(data.text || "");
    const start = text.search(/[\[{]/);
    const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      throw { code: "invalid_json" };
    }
  };

  sample.limits = async function () {
    return { webSearch: false, tools: true };
  };

  window.ERR_LOCAL = {
    session_expired: "Se cerró la sesión del SGI. Volvé a entrar.",
    rate_limited: "Se llegó al límite de uso de la oficina. Probá de nuevo en un rato.",
    sin_config: "La oficina todavía no tiene Gemini configurado en el servidor.",
    sin_permiso: "Tu usuario no tiene permiso para usar la oficina de agentes.",
    refused: "El agente no puede hacer este pedido. Probá escribirlo de otra forma.",
    empty_completion: "No hubo respuesta. Probá con un pedido más corto.",
    invalid_json: "La respuesta llegó incompleta. Probá de nuevo.",
    api: "El servidor no pudo completar el pedido. Probá de nuevo.",
  };

  window.claude = {
    use: async function (name) {
      if (name === "sample") {
        await api("/api/auth/me", { method: "GET" });
        const status = await api("/api/agentes-hashrate/status", { method: "GET" });
        if (!status.ready) throw { code: "sin_config", message: window.ERR_LOCAL.sin_config };
        window.__sgiGeminiMock = Boolean(status.mock);
        return sample;
      }
      if (name === "db") {
        await seedIfNeeded();
        return db;
      }
      return null;
    },
  };

  window.addEventListener("storage", function (e) {
    if (e.key === STORE_KEY) notify();
  });
})();
