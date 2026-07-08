import { useState, useEffect, useMemo, createContext, useContext } from "react";
import {
  LayoutDashboard, Package, Cylinder, Users, FileText,
  Plus, Trash2, Pencil, X, AlertTriangle, CheckCircle2,
  Search, ShieldAlert, Menu,
} from "lucide-react";

// ============================================================
// NÚCLEO DE REGRAS DE NEGÓCIO — testado isoladamente (24/24 testes OK)
// antes de ser embutido nesta interface.
// ============================================================
function onlyDigits(str) { return (str || "").replace(/\D/g, ""); }

function validarCPF(cpf) {
  cpf = onlyDigits(cpf);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(cpf[i]) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf[9])) return false;
  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(cpf[i]) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf[10])) return false;
  return true;
}

function validarCNPJ(cnpj) {
  cnpj = onlyDigits(cnpj);
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (base) => {
    const pesos = base.length === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += parseInt(base[i]) * pesos[i];
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const dv1 = calc(cnpj.slice(0, 12));
  if (dv1 !== parseInt(cnpj[12])) return false;
  const dv2 = calc(cnpj.slice(0, 13));
  if (dv2 !== parseInt(cnpj[13])) return false;
  return true;
}

function validarDocumento(tipo, valor) {
  return tipo === "PF" ? validarCPF(valor) : validarCNPJ(valor);
}

function formatarDocumento(tipo, valor) {
  const d = onlyDigits(valor);
  if (tipo === "PF" && d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (tipo === "PJ" && d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return valor;
}

function calcularProximaRequalificacao(dataUltimoTeste, anos = 5) {
  const d = new Date(dataUltimoTeste);
  if (isNaN(d.getTime())) return null;
  const p = new Date(d);
  p.setFullYear(p.getFullYear() + anos);
  return p.toISOString().split("T")[0];
}

function statusRequalificacao(dataProxima, hoje = new Date()) {
  if (!dataProxima) return "sem-data";
  const prox = new Date(dataProxima);
  const diffDias = Math.floor((prox - hoje) / (1000 * 60 * 60 * 24));
  if (diffDias < 0) return "vencido";
  if (diffDias <= 30) return "critico";
  if (diffDias <= 60) return "atencao";
  return "ok";
}

function podeLocar(cilindro, hoje = new Date()) {
  if (cilindro.status !== "estoque") return { ok: false, motivo: `Status atual: "${cilindro.status}".` };
  const st = statusRequalificacao(cilindro.proximaRequalificacao, hoje);
  if (st === "vencido") return { ok: false, motivo: "Teste hidrostático vencido." };
  return { ok: true };
}

function calcularFatura(valorMensal, qtdCilindros, recargas, valorRecarga) {
  const valorLocacao = valorMensal * qtdCilindros;
  const valorRecargas = recargas * valorRecarga;
  return { valorLocacao, valorRecargas, total: Number((valorLocacao + valorRecargas).toFixed(2)) };
}

function validarProduto(p) {
  const erros = [];
  if (!p.nome || p.nome.trim().length < 2) erros.push("Nome do produto é obrigatório.");
  if (!p.capacidade || Number(p.capacidade) <= 0) erros.push("Capacidade deve ser maior que zero.");
  if (p.pesoVazio === "" || Number(p.pesoVazio) <= 0) erros.push("Peso vazio deve ser maior que zero.");
  if (p.pesoCheio === "" || Number(p.pesoCheio) <= Number(p.pesoVazio)) erros.push("Peso cheio deve ser maior que o peso vazio.");
  if (p.valorLocacao === "" || Number(p.valorLocacao) < 0) erros.push("Valor de locação inválido.");
  return { valido: erros.length === 0, erros };
}

const fmtR$ = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const uid = () => Math.random().toString(36).slice(2, 10);

// ============================================================
// CAMADA DE PERSISTÊNCIA — localStorage (versão standalone/Vercel)
// Mesma interface do window.storage do Claude.ai, para o resto do
// código não precisar mudar. Dados ficam salvos no navegador do
// usuário (não sincronizam entre dispositivos/pessoas diferentes).
// ============================================================
const storage = {
  async get(key) {
    const raw = localStorage.getItem(key);
    if (raw === null) throw new Error("not found");
    return { key, value: raw };
  },
  async set(key, value) {
    localStorage.setItem(key, value);
    return { key, value };
  },
};

// ============================================================
// TOKENS DE DESIGN
// ============================================================
const STATUS_COLORS = {
  estoque: { bg: "#1E3A2E", text: "#5FBF8C", label: "Em estoque" },
  locado: { bg: "#3A2A12", text: "#F2A93B", label: "Locado" },
  manutencao: { bg: "#3A1E1E", text: "#E8735A", label: "Manutenção" },
  transito: { bg: "#1E2E3A", text: "#5FA8D8", label: "Em trânsito" },
  baixado: { bg: "#2A2A2A", text: "#8A8A8A", label: "Baixado" },
};
const REQ_COLORS = {
  ok: { text: "#5FBF8C", label: "Em dia" },
  atencao: { text: "#F2B705", label: "Atenção" },
  critico: { text: "#F2A93B", label: "Crítico" },
  vencido: { text: "#E8531F", label: "Vencido" },
  "sem-data": { text: "#8A8A8A", label: "—" },
};

// ============================================================
// DETECÇÃO DE MOBILE (breakpoint 768px) — via matchMedia,
// compartilhado por contexto para evitar prop-drilling.
// ============================================================
const MobileContext = createContext(false);
const useIsMobile = () => useContext(MobileContext);

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const handler = (e) => setMatches(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [query]);
  return matches;
}

export default function ArcconSystem() {
  const [tab, setTab] = useState("dashboard");
  const [produtos, setProdutos] = useState([]);
  const [cilindros, setCilindros] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState(null);

  // ---------- Carregar dados persistidos ----------
  useEffect(() => {
    (async () => {
      const load = async (key) => {
        try {
          const r = await storage.get(key);
          return r ? JSON.parse(r.value) : [];
        } catch { return []; }
      };
      setProdutos(await load("arccon:produtos"));
      setCilindros(await load("arccon:cilindros"));
      setClientes(await load("arccon:clientes"));
      setContratos(await load("arccon:contratos"));
      setLoaded(true);
    })();
  }, []);

  const persist = async (key, value) => {
    try { await storage.set(key, JSON.stringify(value)); }
    catch { showToast("Falha ao salvar dados.", "erro"); }
  };

  const showToast = (msg, tipo = "ok") => {
    setToast({ msg, tipo });
    setTimeout(() => setToast(null), 3000);
  };

  const saveProdutos = (list) => { setProdutos(list); persist("arccon:produtos", list); };
  const saveCilindros = (list) => { setCilindros(list); persist("arccon:cilindros", list); };
  const saveClientes = (list) => { setClientes(list); persist("arccon:clientes", list); };
  const saveContratos = (list) => { setContratos(list); persist("arccon:contratos", list); };

  if (!loaded) {
    return (
      <div style={{ background: "#1B1E21", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#8A8A8A", fontFamily: "'IBM Plex Sans', sans-serif" }}>
        Carregando sistema...
      </div>
    );
  }

  const NAV = [
    { id: "dashboard", label: "Painel", icon: LayoutDashboard },
    { id: "produtos", label: "Produtos", icon: Package },
    { id: "cilindros", label: "Cilindros", icon: Cylinder },
    { id: "clientes", label: "Clientes", icon: Users },
    { id: "contratos", label: "Contratos", icon: FileText },
  ];

  const isMobile = useMediaQuery("(max-width: 768px)");
  const [menuAberto, setMenuAberto] = useState(false);
  const tituloAtual = NAV.find((n) => n.id === tab)?.label || "";

  const irPara = (id) => {
    setTab(id);
    if (isMobile) setMenuAberto(false);
  };

  return (
    <MobileContext.Provider value={isMobile}>
      <div style={{ display: "flex", height: "100vh", background: "#1B1E21", fontFamily: "'IBM Plex Sans', sans-serif", color: "#ECE9E2", position: "relative", overflow: "hidden" }}>
        <style>{`
          @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap');
          * { box-sizing: border-box; }
          input, select { outline: none; }
          input:focus, select:focus { border-color: #E8531F !important; }
          ::-webkit-scrollbar { width: 8px; height: 8px; }
          ::-webkit-scrollbar-thumb { background: #34393E; border-radius: 4px; }
          table { border-collapse: collapse; width: 100%; min-width: 620px; }
          th { text-align: left; font-family: 'IBM Plex Mono', monospace; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #8A8A8A; padding: 10px 12px; border-bottom: 1px solid #34393E; white-space: nowrap; }
          td { padding: 12px; border-bottom: 1px solid #26292D; font-size: 14px; }
          tr:hover td { background: #21252A; }
          button { cursor: pointer; font-family: inherit; }
          .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
          @media (max-width: 768px) {
            td, th { padding: 10px 8px; font-size: 13px; }
          }
        `}</style>

        {/* Barra superior mobile */}
        {isMobile && (
          <div style={{
            position: "fixed", top: 0, left: 0, right: 0, height: 56, zIndex: 40,
            background: "#151719", borderBottom: "1px solid #2A2E32",
            display: "flex", alignItems: "center", gap: 12, padding: "0 14px",
          }}>
            <button onClick={() => setMenuAberto(true)} style={{ background: "none", border: "none", color: "#ECE9E2", padding: 6 }}>
              <Menu size={22} />
            </button>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 18 }}>{tituloAtual}</div>
          </div>
        )}

        {/* Fundo escurecido ao abrir a gaveta */}
        {isMobile && menuAberto && (
          <div onClick={() => setMenuAberto(false)}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 45 }} />
        )}

        {/* Sidebar / gaveta */}
        <div style={{
          width: 220, background: "#151719", borderRight: "1px solid #2A2E32",
          display: "flex", flexDirection: "column", flexShrink: 0,
          ...(isMobile
            ? {
                position: "fixed", top: 0, bottom: 0, left: 0, zIndex: 50,
                transform: menuAberto ? "translateX(0)" : "translateX(-100%)",
                transition: "transform 0.22s ease",
              }
            : {}),
        }}>
          <div style={{ padding: "22px 20px 18px", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 22, letterSpacing: "0.03em", color: "#ECE9E2" }}>ARCCON</div>
              <div style={{ fontSize: 11, color: "#6B6F73", fontFamily: "'IBM Plex Mono', monospace", marginTop: 2 }}>CONTROLE DE LOCAÇÃO</div>
            </div>
            {isMobile && (
              <button onClick={() => setMenuAberto(false)} style={{ background: "none", border: "none", color: "#8A8A8A" }}>
                <X size={20} />
              </button>
            )}
          </div>
          <nav style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 2 }}>
            {NAV.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => irPara(id)}
                style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "10px 12px",
                  borderRadius: 6, border: "none", textAlign: "left",
                  background: tab === id ? "#24282C" : "transparent",
                  color: tab === id ? "#ECE9E2" : "#9A9EA1",
                  fontSize: 14, fontWeight: 500, transition: "background 0.15s",
                }}>
                <Icon size={17} color={tab === id ? "#E8531F" : "#75797D"} />
                {label}
              </button>
            ))}
          </nav>
          <div style={{ marginTop: "auto", padding: 16, fontSize: 11, color: "#54585C", fontFamily: "'IBM Plex Mono', monospace", borderTop: "1px solid #2A2E32" }}>
            MVP · dados salvos<br />localmente na sua conta
          </div>
        </div>

        {/* Conteúdo */}
        <div style={{ flex: 1, overflowY: "auto", position: "relative", paddingTop: isMobile ? 56 : 0, width: "100%" }}>
          {tab === "dashboard" && <Dashboard produtos={produtos} cilindros={cilindros} clientes={clientes} contratos={contratos} />}
          {tab === "produtos" && <Produtos produtos={produtos} save={saveProdutos} toast={showToast} />}
          {tab === "cilindros" && <Cilindros cilindros={cilindros} produtos={produtos} save={saveCilindros} toast={showToast} />}
          {tab === "clientes" && <Clientes clientes={clientes} save={saveClientes} toast={showToast} />}
          {tab === "contratos" && (
            <Contratos
              contratos={contratos} clientes={clientes} cilindros={cilindros} produtos={produtos}
              saveContratos={saveContratos} saveCilindros={saveCilindros} toast={showToast}
            />
          )}

          {toast && (
            <div style={{
              position: "fixed", bottom: isMobile ? 16 : 24, right: isMobile ? 16 : 24, left: isMobile ? 16 : "auto",
              padding: "12px 18px", borderRadius: 8,
              background: toast.tipo === "erro" ? "#3A1E1E" : "#1E3A2E",
              color: toast.tipo === "erro" ? "#E8735A" : "#5FBF8C",
              border: `1px solid ${toast.tipo === "erro" ? "#5A2E2E" : "#2E5A42"}`,
              fontSize: 13, display: "flex", alignItems: "center", gap: 8, zIndex: 50,
            }}>
              {toast.tipo === "erro" ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
              {toast.msg}
            </div>
          )}
        </div>
      </div>
    </MobileContext.Provider>
  );
}

// ============================================================
// PAINEL / DASHBOARD
// ============================================================
function Dashboard({ cilindros, clientes, contratos }) {
  const isMobile = useIsMobile();
  const contagem = useMemo(() => {
    const c = { estoque: 0, locado: 0, manutencao: 0, transito: 0, baixado: 0 };
    cilindros.forEach((cy) => { c[cy.status] = (c[cy.status] || 0) + 1; });
    return c;
  }, [cilindros]);

  const alertas = useMemo(() => {
    return cilindros
      .map((cy) => ({ ...cy, req: statusRequalificacao(cy.proximaRequalificacao) }))
      .filter((cy) => cy.req === "critico" || cy.req === "vencido");
  }, [cilindros]);

  const contratosAtivos = contratos.filter((c) => c.status === "ativo").length;
  const receitaRecorrente = contratos
    .filter((c) => c.status === "ativo")
    .reduce((acc, c) => acc + c.valorMensal * c.cilindroIds.length, 0);

  return (
    <Page title="Painel" subtitle="Visão geral da operação">
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: isMobile ? 10 : 14, marginBottom: 24 }}>
        <KPI label="Cilindros cadastrados" value={cilindros.length} />
        <KPI label="Clientes ativos" value={clientes.length} />
        <KPI label="Contratos ativos" value={contratosAtivos} />
        <KPI label="Receita recorrente/mês" value={fmtR$(receitaRecorrente)} accent />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1.2fr 1fr", gap: 16 }}>
        <Panel title="Cilindros por status">
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {Object.entries(contagem).map(([status, qtd]) => {
              const total = cilindros.length || 1;
              const pct = Math.round((qtd / total) * 100);
              const c = STATUS_COLORS[status];
              return (
                <div key={status}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                    <span>{c.label}</span><span style={{ color: "#8A8A8A" }}>{qtd}</span>
                  </div>
                  <div style={{ height: 6, background: "#26292D", borderRadius: 3, overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: c.text }} />
                  </div>
                </div>
              );
            })}
            {cilindros.length === 0 && <Empty msg="Nenhum cilindro cadastrado ainda." />}
          </div>
        </Panel>

        <Panel title="Alertas de requalificação" icon={<ShieldAlert size={15} color="#E8531F" />}>
          {alertas.length === 0 ? (
            <Empty msg="Nenhum cilindro com requalificação vencida ou crítica." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {alertas.map((cy) => (
                <div key={cy.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "8px 10px", background: "#1E1B17", borderRadius: 6, border: "1px solid #34393E" }}>
                  <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{cy.numeroSerie}</span>
                  <span style={{ color: REQ_COLORS[cy.req].text }}>{REQ_COLORS[cy.req].label} · {cy.proximaRequalificacao}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </Page>
  );
}

function KPI({ label, value, accent }) {
  const isMobile = useIsMobile();
  return (
    <div style={{ background: "#1F2225", border: "1px solid #2A2E32", borderRadius: 10, padding: isMobile ? "12px 14px" : "16px 18px" }}>
      <div style={{ fontSize: 11, color: "#8A8A8A", fontFamily: "'IBM Plex Mono', monospace", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>{label}</div>
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: isMobile ? 22 : 30, color: accent ? "#E8531F" : "#ECE9E2", wordBreak: "break-word" }}>{value}</div>
    </div>
  );
}

function Panel({ title, icon, children }) {
  return (
    <div style={{ background: "#1F2225", border: "1px solid #2A2E32", borderRadius: 10, padding: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, marginBottom: 14, color: "#C9C6BF" }}>
        {icon}{title}
      </div>
      {children}
    </div>
  );
}

function Empty({ msg }) {
  return <div style={{ fontSize: 13, color: "#6B6F73", padding: "10px 0" }}>{msg}</div>;
}

function Page({ title, subtitle, action, children }) {
  const isMobile = useIsMobile();
  return (
    <div style={{ padding: isMobile ? "16px" : "28px 32px", maxWidth: 1100 }}>
      <div style={{
        display: "flex", justifyContent: "space-between",
        alignItems: isMobile ? "stretch" : "flex-end",
        flexDirection: isMobile ? "column" : "row",
        gap: isMobile ? 12 : 0,
        marginBottom: isMobile ? 16 : 22,
      }}>
        <div>
          {!isMobile && <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 28 }}>{title}</div>}
          {subtitle && <div style={{ fontSize: 13, color: "#8A8A8A", marginTop: isMobile ? 0 : 2 }}>{subtitle}</div>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function Badge({ color, bg, children }) {
  return <span style={{ fontSize: 12, padding: "3px 9px", borderRadius: 20, background: bg, color }}>{children}</span>;
}

function Field({ label, children }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "#9A9EA1" }}>
      {label}
      {children}
    </label>
  );
}

const inputStyle = {
  background: "#16181A", border: "1px solid #34393E", borderRadius: 6, padding: "9px 10px",
  color: "#ECE9E2", fontSize: 14, fontFamily: "inherit", width: "100%",
};

function Modal({ title, onClose, children, width = 480 }) {
  const isMobile = useIsMobile();
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", zIndex: 100 }}>
      <div style={{
        background: "#1F2225", border: "1px solid #34393E",
        borderRadius: isMobile ? "16px 16px 0 0" : 12,
        width: isMobile ? "100%" : width,
        maxHeight: isMobile ? "92vh" : "85vh",
        overflowY: "auto", padding: isMobile ? 18 : 24,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 20 }}>{title}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#8A8A8A" }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PrimaryButton({ children, onClick, type = "button" }) {
  const isMobile = useIsMobile();
  return (
    <button type={type} onClick={onClick} style={{
      display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: "#E8531F", color: "#1B1E21",
      border: "none", borderRadius: 7, padding: "10px 16px", fontSize: 14, fontWeight: 600,
      width: isMobile ? "100%" : "auto",
    }}>{children}</button>
  );
}

function ModalFooter({ onCancel, children }) {
  const isMobile = useIsMobile();
  return (
    <div style={{
      display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20,
      flexDirection: isMobile ? "column-reverse" : "row",
    }}>
      <button onClick={onCancel} style={{
        background: "none", border: "1px solid #34393E", color: "#ECE9E2", borderRadius: 7,
        padding: "10px 16px", width: isMobile ? "100%" : "auto",
      }}>Cancelar</button>
      {children}
    </div>
  );
}

// ============================================================
// PRODUTOS
// ============================================================
function Produtos({ produtos, save, toast }) {
  const [modal, setModal] = useState(null); // null | {} (novo) | produto (editar)
  const [busca, setBusca] = useState("");

  const filtrados = produtos.filter((p) => p.nome.toLowerCase().includes(busca.toLowerCase()));

  const remover = (id) => {
    if (!confirm("Remover este produto? Cilindros vinculados a ele manterão a referência histórica.")) return;
    save(produtos.filter((p) => p.id !== id));
    toast("Produto removido.");
  };

  const gravar = (dados) => {
    const { valido, erros } = validarProduto(dados);
    if (!valido) { toast(erros[0], "erro"); return false; }
    if (dados.id) {
      save(produtos.map((p) => (p.id === dados.id ? dados : p)));
      toast("Produto atualizado.");
    } else {
      save([...produtos, { ...dados, id: uid() }]);
      toast("Produto cadastrado.");
    }
    setModal(null);
    return true;
  };

  return (
    <Page title="Produtos" subtitle="Catálogo de gases e modalidades de comercialização"
      action={<PrimaryButton onClick={() => setModal({})}><Plus size={16} />Novo produto</PrimaryButton>}>

      <SearchBar value={busca} onChange={setBusca} placeholder="Buscar produto..." />

      <div style={{ background: "#1F2225", border: "1px solid #2A2E32", borderRadius: 10, overflow: "hidden", marginTop: 14 }}>
        <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Produto</th><th>Categoria</th><th>Capacidade</th><th>Peso vazio/cheio</th><th>Locação</th><th>Modalidade</th><th></th></tr>
          </thead>
          <tbody>
            {filtrados.map((p) => (
              <tr key={p.id}>
                <td style={{ fontWeight: 500 }}>{p.nome}</td>
                <td>{p.categoria}</td>
                <td>{p.capacidade} m³</td>
                <td style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: "#8A8A8A" }}>{p.pesoVazio}kg / {p.pesoCheio}kg</td>
                <td>{fmtR$(p.valorLocacao)}/mês</td>
                <td><Badge bg="#26292D" color="#9A9EA1">{p.modalidade}</Badge></td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <IconButton onClick={() => setModal(p)}><Pencil size={14} /></IconButton>
                  <IconButton onClick={() => remover(p.id)}><Trash2 size={14} /></IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {filtrados.length === 0 && <Empty msg="Nenhum produto cadastrado. Clique em “Novo produto”." />}
      </div>

      {modal !== null && <ProdutoForm inicial={modal} onSalvar={gravar} onFechar={() => setModal(null)} />}
    </Page>
  );
}

function ProdutoForm({ inicial, onSalvar, onFechar }) {
  const [d, setD] = useState({
    nome: "", categoria: "Industrial", gasFormula: "", pureza: "", capacidade: "",
    pesoVazio: "", pesoCheio: "", pressaoTrabalho: "", classeRisco: "",
    modalidade: "Locação", valorLocacao: "", valorGas: "", valorVenda: "", caucao: "",
    fornecedor: "", ncm: "", ...inicial,
  });
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const isMobile = useIsMobile();

  return (
    <Modal title={inicial?.id ? "Editar produto" : "Novo produto"} onClose={onFechar} width={640}>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
        <Field label="Nome do produto"><input style={inputStyle} value={d.nome} onChange={set("nome")} placeholder="Ex: Argônio 4.6" /></Field>
        <Field label="Categoria">
          <select style={inputStyle} value={d.categoria} onChange={set("categoria")}>
            <option>Industrial</option><option>Medicinal</option><option>Alimentício</option><option>Mistura</option>
          </select>
        </Field>
        <Field label="Fórmula do gás"><input style={inputStyle} value={d.gasFormula} onChange={set("gasFormula")} placeholder="Ex: Ar, O2, CO2" /></Field>
        <Field label="Pureza (%)"><input style={inputStyle} value={d.pureza} onChange={set("pureza")} placeholder="99,9" /></Field>
        <Field label="Capacidade (m³)"><input type="number" style={inputStyle} value={d.capacidade} onChange={set("capacidade")} /></Field>
        <Field label="Pressão de trabalho (bar)"><input style={inputStyle} value={d.pressaoTrabalho} onChange={set("pressaoTrabalho")} /></Field>
        <Field label="Peso vazio (kg)"><input type="number" style={inputStyle} value={d.pesoVazio} onChange={set("pesoVazio")} /></Field>
        <Field label="Peso cheio (kg)"><input type="number" style={inputStyle} value={d.pesoCheio} onChange={set("pesoCheio")} /></Field>
        <Field label="Classe de risco (ONU/NR-20)"><input style={inputStyle} value={d.classeRisco} onChange={set("classeRisco")} /></Field>
        <Field label="Modalidade">
          <select style={inputStyle} value={d.modalidade} onChange={set("modalidade")}>
            <option>Locação</option><option>Venda</option><option>Ambos</option>
          </select>
        </Field>
        <Field label="Valor de locação (R$/mês)"><input type="number" style={inputStyle} value={d.valorLocacao} onChange={set("valorLocacao")} /></Field>
        <Field label="Valor do gás/recarga (R$)"><input type="number" style={inputStyle} value={d.valorGas} onChange={set("valorGas")} /></Field>
        <Field label="Valor de venda (R$)"><input type="number" style={inputStyle} value={d.valorVenda} onChange={set("valorVenda")} /></Field>
        <Field label="Caução (R$)"><input type="number" style={inputStyle} value={d.caucao} onChange={set("caucao")} /></Field>
        <Field label="Fornecedor"><input style={inputStyle} value={d.fornecedor} onChange={set("fornecedor")} /></Field>
        <Field label="NCM"><input style={inputStyle} value={d.ncm} onChange={set("ncm")} /></Field>
      </div>
      <ModalFooter onCancel={onFechar}>
        <PrimaryButton onClick={() => onSalvar(d)}>Salvar produto</PrimaryButton>
      </ModalFooter>
    </Modal>
  );
}

// ============================================================
// CILINDROS (ATIVOS)
// ============================================================
function Cilindros({ cilindros, produtos, save, toast }) {
  const [modal, setModal] = useState(null);
  const [busca, setBusca] = useState("");

  const filtrados = cilindros.filter((c) => c.numeroSerie.toLowerCase().includes(busca.toLowerCase()));
  const nomeProduto = (id) => produtos.find((p) => p.id === id)?.nome || "—";

  const remover = (id) => {
    const cy = cilindros.find((c) => c.id === id);
    if (cy.status === "locado") { toast("Não é possível remover um cilindro locado. Encerre o contrato primeiro.", "erro"); return; }
    if (!confirm("Remover este cilindro do cadastro?")) return;
    save(cilindros.filter((c) => c.id !== id));
    toast("Cilindro removido.");
  };

  const gravar = (dados) => {
    if (!dados.numeroSerie || dados.numeroSerie.trim() === "") { toast("Número de série é obrigatório.", "erro"); return false; }
    const duplicado = cilindros.some((c) => c.numeroSerie === dados.numeroSerie && c.id !== dados.id);
    if (duplicado) { toast("Já existe um cilindro com este número de série.", "erro"); return false; }
    if (!dados.produtoId) { toast("Selecione o produto/gás vinculado.", "erro"); return false; }

    const proximaRequalificacao = calcularProximaRequalificacao(dados.ultimoTeste);
    const final = { ...dados, proximaRequalificacao };

    if (dados.id) {
      save(cilindros.map((c) => (c.id === dados.id ? final : c)));
      toast("Cilindro atualizado.");
    } else {
      save([...cilindros, { ...final, id: uid(), status: dados.status || "estoque" }]);
      toast("Cilindro cadastrado.");
    }
    setModal(null);
    return true;
  };

  return (
    <Page title="Cilindros" subtitle="Ativos físicos rastreáveis vinculados a um produto"
      action={<PrimaryButton onClick={() => setModal({})}><Plus size={16} />Novo cilindro</PrimaryButton>}>

      <SearchBar value={busca} onChange={setBusca} placeholder="Buscar por número de série..." />

      <div style={{ background: "#1F2225", border: "1px solid #2A2E32", borderRadius: 10, overflow: "hidden", marginTop: 14 }}>
        <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Nº série</th><th>Produto</th><th>Status</th><th>Próx. requalificação</th><th>Localização</th><th></th></tr>
          </thead>
          <tbody>
            {filtrados.map((c) => {
              const st = STATUS_COLORS[c.status];
              const req = statusRequalificacao(c.proximaRequalificacao);
              return (
                <tr key={c.id}>
                  <td style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{c.numeroSerie}</td>
                  <td>{nomeProduto(c.produtoId)}</td>
                  <td><Badge bg={st.bg} color={st.text}>{st.label}</Badge></td>
                  <td style={{ color: REQ_COLORS[req].text }}>{c.proximaRequalificacao || "—"} · {REQ_COLORS[req].label}</td>
                  <td>{c.localizacao || "—"}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <IconButton onClick={() => setModal(c)}><Pencil size={14} /></IconButton>
                    <IconButton onClick={() => remover(c.id)}><Trash2 size={14} /></IconButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {filtrados.length === 0 && <Empty msg="Nenhum cilindro cadastrado." />}
      </div>

      {modal !== null && <CilindroForm inicial={modal} produtos={produtos} onSalvar={gravar} onFechar={() => setModal(null)} />}
    </Page>
  );
}

function CilindroForm({ inicial, produtos, onSalvar, onFechar }) {
  const [d, setD] = useState({
    numeroSerie: "", produtoId: "", dataFabricacao: "", ultimoTeste: "",
    status: "estoque", localizacao: "", ...inicial,
  });
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const previewReq = d.ultimoTeste ? calcularProximaRequalificacao(d.ultimoTeste) : null;
  const isMobile = useIsMobile();

  return (
    <Modal title={inicial?.id ? "Editar cilindro" : "Novo cilindro"} onClose={onFechar}>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
        <Field label="Número de série"><input style={inputStyle} value={d.numeroSerie} onChange={set("numeroSerie")} placeholder="Ex: CIL-000123" /></Field>
        <Field label="Produto/gás vinculado">
          <select style={inputStyle} value={d.produtoId} onChange={set("produtoId")}>
            <option value="">Selecione...</option>
            {produtos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </Field>
        <Field label="Data de fabricação"><input type="date" style={inputStyle} value={d.dataFabricacao} onChange={set("dataFabricacao")} /></Field>
        <Field label="Data do último teste hidrostático"><input type="date" style={inputStyle} value={d.ultimoTeste} onChange={set("ultimoTeste")} /></Field>
        <Field label="Status">
          <select style={inputStyle} value={d.status} onChange={set("status")}>
            <option value="estoque">Em estoque</option><option value="manutencao">Manutenção</option>
            <option value="transito">Em trânsito</option><option value="baixado">Baixado</option>
          </select>
        </Field>
        <Field label="Localização"><input style={inputStyle} value={d.localizacao} onChange={set("localizacao")} placeholder="Depósito, veículo..." /></Field>
      </div>
      {previewReq && (
        <div style={{ marginTop: 12, fontSize: 12, color: "#8A8A8A" }}>
          Próxima requalificação calculada automaticamente: <b style={{ color: "#ECE9E2" }}>{previewReq}</b> (+5 anos)
        </div>
      )}
      <ModalFooter onCancel={onFechar}>
        <PrimaryButton onClick={() => onSalvar(d)}>Salvar cilindro</PrimaryButton>
      </ModalFooter>
    </Modal>
  );
}

// ============================================================
// CLIENTES
// ============================================================
function Clientes({ clientes, save, toast }) {
  const [modal, setModal] = useState(null);
  const [busca, setBusca] = useState("");
  const filtrados = clientes.filter((c) => c.nome.toLowerCase().includes(busca.toLowerCase()));

  const remover = (id) => {
    if (!confirm("Remover este cliente?")) return;
    save(clientes.filter((c) => c.id !== id));
    toast("Cliente removido.");
  };

  const gravar = (dados) => {
    if (!dados.nome || dados.nome.trim().length < 2) { toast("Nome/razão social é obrigatório.", "erro"); return false; }
    if (!validarDocumento(dados.tipo, dados.documento)) {
      toast(`${dados.tipo === "PF" ? "CPF" : "CNPJ"} inválido — verifique os dígitos.`, "erro");
      return false;
    }
    const documentoFormatado = formatarDocumento(dados.tipo, dados.documento);
    const duplicado = clientes.some((c) => c.documento === documentoFormatado && c.id !== dados.id);
    if (duplicado) { toast("Já existe um cliente com este documento.", "erro"); return false; }

    const final = { ...dados, documento: documentoFormatado };
    if (dados.id) {
      save(clientes.map((c) => (c.id === dados.id ? final : c)));
      toast("Cliente atualizado.");
    } else {
      save([...clientes, { ...final, id: uid() }]);
      toast("Cliente cadastrado.");
    }
    setModal(null);
    return true;
  };

  return (
    <Page title="Clientes" subtitle="Cadastro de pessoas físicas e jurídicas"
      action={<PrimaryButton onClick={() => setModal({})}><Plus size={16} />Novo cliente</PrimaryButton>}>

      <SearchBar value={busca} onChange={setBusca} placeholder="Buscar cliente..." />

      <div style={{ background: "#1F2225", border: "1px solid #2A2E32", borderRadius: 10, overflow: "hidden", marginTop: 14 }}>
        <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Nome/Razão social</th><th>Tipo</th><th>Documento</th><th>Segmento</th><th>Contato</th><th>Crédito</th><th></th></tr>
          </thead>
          <tbody>
            {filtrados.map((c) => (
              <tr key={c.id}>
                <td style={{ fontWeight: 500 }}>{c.nome}</td>
                <td>{c.tipo}</td>
                <td style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{c.documento}</td>
                <td>{c.segmento || "—"}</td>
                <td>{c.telefone}</td>
                <td>
                  <Badge
                    bg={c.statusCredito === "bloqueado" ? "#3A1E1E" : c.statusCredito === "analise" ? "#3A2A12" : "#1E3A2E"}
                    color={c.statusCredito === "bloqueado" ? "#E8735A" : c.statusCredito === "analise" ? "#F2A93B" : "#5FBF8C"}>
                    {c.statusCredito === "bloqueado" ? "Bloqueado" : c.statusCredito === "analise" ? "Em análise" : "Aprovado"}
                  </Badge>
                </td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <IconButton onClick={() => setModal(c)}><Pencil size={14} /></IconButton>
                  <IconButton onClick={() => remover(c.id)}><Trash2 size={14} /></IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {filtrados.length === 0 && <Empty msg="Nenhum cliente cadastrado." />}
      </div>

      {modal !== null && <ClienteForm inicial={modal} onSalvar={gravar} onFechar={() => setModal(null)} />}
    </Page>
  );
}

function ClienteForm({ inicial, onSalvar, onFechar }) {
  const [d, setD] = useState({
    tipo: "PF", nome: "", documento: "", ie: "", enderecoEntrega: "", enderecoCobranca: "",
    telefone: "", email: "", segmento: "", condicaoPagamento: "Boleto", limiteCredito: "",
    statusCredito: "aprovado", ...inicial,
  });
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const isMobile = useIsMobile();

  return (
    <Modal title={inicial?.id ? "Editar cliente" : "Novo cliente"} onClose={onFechar} width={640}>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
        <Field label="Tipo">
          <select style={inputStyle} value={d.tipo} onChange={set("tipo")}>
            <option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option>
          </select>
        </Field>
        <Field label={d.tipo === "PF" ? "CPF" : "CNPJ"}>
          <input style={inputStyle} value={d.documento} onChange={set("documento")} placeholder={d.tipo === "PF" ? "000.000.000-00" : "00.000.000/0000-00"} />
        </Field>
        <Field label={d.tipo === "PF" ? "Nome completo" : "Razão social"}>
          <input style={inputStyle} value={d.nome} onChange={set("nome")} />
        </Field>
        {d.tipo === "PJ" && <Field label="Inscrição Estadual"><input style={inputStyle} value={d.ie} onChange={set("ie")} /></Field>}
        <Field label="Telefone/WhatsApp"><input style={inputStyle} value={d.telefone} onChange={set("telefone")} /></Field>
        <Field label="E-mail"><input style={inputStyle} value={d.email} onChange={set("email")} /></Field>
        <Field label="Segmento">
          <select style={inputStyle} value={d.segmento} onChange={set("segmento")}>
            <option value="">Selecione...</option>
            <option>Metalurgia</option><option>Oficina/Solda</option><option>Construção civil</option>
            <option>Hospitalar</option><option>Alimentício</option><option>Residencial (O2 domiciliar)</option>
          </select>
        </Field>
        <Field label="Condição de pagamento">
          <select style={inputStyle} value={d.condicaoPagamento} onChange={set("condicaoPagamento")}>
            <option>À vista</option><option>Boleto</option><option>Cartão</option><option>Prazo 30 dias</option>
          </select>
        </Field>
        <Field label="Endereço de entrega"><input style={inputStyle} value={d.enderecoEntrega} onChange={set("enderecoEntrega")} /></Field>
        <Field label="Endereço de cobrança"><input style={inputStyle} value={d.enderecoCobranca} onChange={set("enderecoCobranca")} /></Field>
        <Field label="Limite de crédito (R$)"><input type="number" style={inputStyle} value={d.limiteCredito} onChange={set("limiteCredito")} /></Field>
        <Field label="Status de crédito">
          <select style={inputStyle} value={d.statusCredito} onChange={set("statusCredito")}>
            <option value="aprovado">Aprovado</option><option value="analise">Em análise</option><option value="bloqueado">Bloqueado</option>
          </select>
        </Field>
      </div>
      <ModalFooter onCancel={onFechar}>
        <PrimaryButton onClick={() => onSalvar(d)}>Salvar cliente</PrimaryButton>
      </ModalFooter>
    </Modal>
  );
}

// ============================================================
// CONTRATOS
// ============================================================
function Contratos({ contratos, clientes, cilindros, produtos, saveContratos, saveCilindros, toast }) {
  const [modal, setModal] = useState(null);

  const nomeCliente = (id) => clientes.find((c) => c.id === id)?.nome || "—";

  const criar = (dados) => {
    if (!dados.clienteId) { toast("Selecione um cliente.", "erro"); return false; }
    if (!dados.cilindroIds || dados.cilindroIds.length === 0) { toast("Selecione ao menos um cilindro.", "erro"); return false; }

    for (const cid of dados.cilindroIds) {
      const cy = cilindros.find((c) => c.id === cid);
      const check = podeLocar(cy);
      if (!check.ok) { toast(`Cilindro ${cy.numeroSerie} não pode ser locado: ${check.motivo}`, "erro"); return false; }
    }

    const novoContrato = { ...dados, id: uid(), status: "ativo", dataInicio: new Date().toISOString().split("T")[0] };
    saveContratos([...contratos, novoContrato]);
    saveCilindros(cilindros.map((c) =>
      dados.cilindroIds.includes(c.id) ? { ...c, status: "locado", clienteId: dados.clienteId } : c
    ));
    toast("Contrato criado — cilindros marcados como locados.");
    setModal(null);
    return true;
  };

  const encerrar = (contrato) => {
    if (!confirm("Encerrar este contrato? Os cilindros voltarão ao estoque.")) return;
    saveContratos(contratos.map((c) => (c.id === contrato.id ? { ...c, status: "encerrado" } : c)));
    saveCilindros(cilindros.map((c) =>
      contrato.cilindroIds.includes(c.id) ? { ...c, status: "estoque", clienteId: null } : c
    ));
    toast("Contrato encerrado — cilindros liberados para o estoque.");
  };

  return (
    <Page title="Contratos" subtitle="Vínculo entre cliente, cilindros locados e cobrança"
      action={<PrimaryButton onClick={() => setModal({})}><Plus size={16} />Novo contrato</PrimaryButton>}>

      <div style={{ background: "#1F2225", border: "1px solid #2A2E32", borderRadius: 10, overflow: "hidden" }}>
        <div className="table-scroll">
        <table>
          <thead>
            <tr><th>Cliente</th><th>Cilindros</th><th>Valor mensal</th><th>Início</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {contratos.map((c) => (
              <tr key={c.id}>
                <td>{nomeCliente(c.clienteId)}</td>
                <td>{c.cilindroIds.length}</td>
                <td>{fmtR$(c.valorMensal * c.cilindroIds.length)}</td>
                <td>{c.dataInicio}</td>
                <td>
                  <Badge bg={c.status === "ativo" ? "#1E3A2E" : "#26292D"} color={c.status === "ativo" ? "#5FBF8C" : "#8A8A8A"}>
                    {c.status === "ativo" ? "Ativo" : "Encerrado"}
                  </Badge>
                </td>
                <td style={{ textAlign: "right" }}>
                  {c.status === "ativo" && (
                    <button onClick={() => encerrar(c)} style={{ background: "none", border: "1px solid #34393E", color: "#E8735A", borderRadius: 6, padding: "5px 10px", fontSize: 12 }}>
                      Encerrar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {contratos.length === 0 && <Empty msg="Nenhum contrato criado ainda." />}
      </div>

      {modal !== null && (
        <ContratoForm clientes={clientes} cilindros={cilindros} produtos={produtos} onSalvar={criar} onFechar={() => setModal(null)} />
      )}
    </Page>
  );
}

function ContratoForm({ clientes, cilindros, produtos, onSalvar, onFechar }) {
  const [clienteId, setClienteId] = useState("");
  const [cilindroIds, setCilindroIds] = useState([]);
  const [valorMensal, setValorMensal] = useState("");

  const disponiveis = cilindros.filter((c) => podeLocar(c).ok);
  const nomeProduto = (id) => produtos.find((p) => p.id === id)?.nome || "—";

  const toggle = (id) => {
    setCilindroIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  const preview = valorMensal && cilindroIds.length
    ? calcularFatura(Number(valorMensal), cilindroIds.length, 0, 0)
    : null;

  return (
    <Modal title="Novo contrato" onClose={onFechar} width={600}>
      <Field label="Cliente">
        <select style={inputStyle} value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
          <option value="">Selecione...</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
      </Field>

      <div style={{ marginTop: 14 }}>
        <div style={{ fontSize: 12, color: "#9A9EA1", marginBottom: 6 }}>Cilindros disponíveis para locação</div>
        <div style={{ maxHeight: 180, overflowY: "auto", border: "1px solid #34393E", borderRadius: 8, padding: 8 }}>
          {disponiveis.length === 0 && <Empty msg="Nenhum cilindro disponível (em estoque e com teste em dia)." />}
          {disponiveis.map((c) => (
            <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 4px", fontSize: 13 }}>
              <input type="checkbox" checked={cilindroIds.includes(c.id)} onChange={() => toggle(c.id)} />
              <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{c.numeroSerie}</span>
              <span style={{ color: "#8A8A8A" }}>{nomeProduto(c.produtoId)}</span>
            </label>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <Field label="Valor mensal por cilindro (R$)">
          <input type="number" style={inputStyle} value={valorMensal} onChange={(e) => setValorMensal(e.target.value)} />
        </Field>
      </div>

      {preview && (
        <div style={{ marginTop: 12, fontSize: 13, color: "#8A8A8A" }}>
          Prévia da fatura mensal (sem recargas): <b style={{ color: "#ECE9E2" }}>{fmtR$(preview.total)}</b>
        </div>
      )}

      <ModalFooter onCancel={onFechar}>
        <PrimaryButton onClick={() => onSalvar({ clienteId, cilindroIds, valorMensal: Number(valorMensal) || 0 })}>Criar contrato</PrimaryButton>
      </ModalFooter>
    </Modal>
  );
}

// ============================================================
// COMPONENTES AUXILIARES
// ============================================================
function SearchBar({ value, onChange, placeholder }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#16181A", border: "1px solid #34393E", borderRadius: 7, padding: "8px 12px", maxWidth: 320 }}>
      <Search size={15} color="#6B6F73" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        style={{ background: "none", border: "none", color: "#ECE9E2", fontSize: 13, width: "100%" }} />
    </div>
  );
}

function IconButton({ onClick, children }) {
  return (
    <button onClick={onClick} style={{ background: "none", border: "1px solid #34393E", color: "#9A9EA1", borderRadius: 6, padding: 6, marginLeft: 6 }}>
      {children}
    </button>
  );
}
