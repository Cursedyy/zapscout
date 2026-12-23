// @vitest-environment happy-dom
import { forwardRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { atualizaMapaCerebro, PAPEIS_MIMO, type PapelMimo } from "@/lib/mimo-acesso";
import { Route } from "@/routes/_authenticated/mimo";

const estado = vi.hoisted(() => ({
  tema: true,
  caminho: "/mimo/meta-ads",
  papel: "marketing" as PapelMimo,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useRouteContext: () => ({
      mimoAcesso: {
        autorizado: true,
        empresa: "MiMo",
        nome: "Teste",
        papel: estado.papel,
        cargo: "Teste",
      },
    }),
  }),
  // Repassa ref e handlers, como o Link real: a dica do menu (Radix asChild) precisa deles.
  Link: forwardRef<HTMLAnchorElement, { to: string; children?: React.ReactNode }>(
    function Link({ to, children, ...rest }, ref) {
      return (
        <a ref={ref} href={to} {...rest}>
          {children}
        </a>
      );
    },
  ),
  Outlet: () => null,
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (value: unknown) => unknown }) =>
    select({ location: { pathname: estado.caminho }, isLoading: false }),
}));
vi.mock("@/lib/mimo-tema", () => ({
  FONTE_MARCA_URL: "",
  get MIMO_TEMA_MARCA() {
    return estado.tema;
  },
  get TEMA_MIMO() {
    return estado.tema ? "mimo-marca" : undefined;
  },
}));
vi.mock("@/lib/use-mimo-preload", () => ({
  useMimoPreload: () => Object.assign(vi.fn(), { cancelar: vi.fn() }),
}));
vi.mock("@/lib/mimo.functions", () => ({ obterAcessoMimo: vi.fn() }));
vi.mock("@/components/mimo-feedback-button", () => ({
  MimoFeedbackButton: ({ vaga }: { vaga?: HTMLElement | null }) => {
    const botao = <button type="button">Dar feedback</button>;
    return vaga ? createPortal(botao, vaga) : botao;
  },
}));
vi.mock("@/components/notification-bell", () => ({ NotificationBell: () => null }));
vi.mock("@/components/mimo-leads-espera", () => ({
  MimoLeadsEspera: (p: { dispensados: string[]; onDispensar: (ids: string[]) => void }) => (
    <button type="button" onClick={() => p.onDispensar([...p.dispensados, "lead"])}>
      Fila flutuante, {p.dispensados.length} dispensados
    </button>
  ),
}));
vi.mock("@/components/mimo-feedback-nav-indicator", () => ({
  MimoFeedbackNavIndicator: () => null,
}));

function renderMenu(papel: PapelMimo, caminho: string) {
  estado.papel = papel;
  estado.caminho = caminho;
  const Layout = Route.options.component!;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Layout />
    </QueryClientProvider>,
  );
  return within(screen.getByRole("navigation", { name: "Navegação MiMo" }));
}

const guardado = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (chave: string) => guardado.get(chave) ?? null,
  setItem: (chave: string, valor: string) => guardado.set(chave, valor),
  clear: () => guardado.clear(),
});
// Leads abre com o menu recolhido; os testes dos grupos usam o menu aberto.
beforeEach(() => localStorage.setItem("mimo:menu-recolhido", '{"leads":false}'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  estado.tema = true;
});

const grupo = (menu: ReturnType<typeof renderMenu>, nome: string) =>
  menu.getByRole("button", { name: nome });

it("agrupa as páginas por setor e abre o grupo da página atual", () => {
  const menu = renderMenu("administrador", "/mimo/rastreamento");
  expect(grupo(menu, "Dashboard").getAttribute("aria-expanded")).toBe("false");
  for (const nome of ["Comercial", "Pedidos e entregas", "Marketing", "Atendimento", "Gestão"])
    expect(grupo(menu, nome)).toBeTruthy();
  expect(grupo(menu, "Pedidos e entregas").getAttribute("aria-expanded")).toBe("true");
  expect(menu.getByRole("link", { name: "Rastreamento" }).getAttribute("href")).toBe(
    "/mimo/rastreamento",
  );
  expect(grupo(menu, "Comercial").getAttribute("aria-expanded")).toBe("false");
  expect(menu.queryByRole("link", { name: "Leads" })).toBeNull();
});

it("abre e fecha o grupo Marketing mantendo Campanhas e Campanha de desenhos juntos", () => {
  const menu = renderMenu("marketing", "/mimo/meta-ads");
  const toggle = grupo(menu, "Marketing");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const desenhos = menu.getByRole("link", { name: "Campanha de desenhos" });
  expect(desenhos.getAttribute("href")).toBe("/mimo/campanha-desenhos");
  expect(desenhos.closest("ul")?.id).toBe(toggle.getAttribute("aria-controls"));
  expect(menu.getByRole("link", { name: "Campanhas" }).getAttribute("href")).toBe(
    "/mimo/campanhas",
  );
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(menu.queryByRole("link", { name: "Campanha de desenhos" })).toBeNull();
  fireEvent.click(toggle);
  expect(menu.getByRole("link", { name: "Campanha de desenhos" })).toBeTruthy();
});

it("divide o Dashboard em Tráfego pago, Tele-venda e DRE conforme o cargo", () => {
  const gestor = renderMenu("gestor", "/mimo");
  expect(grupo(gestor, "Dashboard").getAttribute("aria-expanded")).toBe("true");
  for (const [nome, rota] of [
    ["Tráfego pago", "/mimo/trafego-pago"],
    ["Tele-venda", "/mimo"],
    ["DRE", "/mimo/dre"],
  ])
    expect(gestor.getByRole("link", { name: nome }).getAttribute("href")).toBe(rota);
  cleanup();
  const marketing = renderMenu("marketing", "/mimo/trafego-pago");
  expect(marketing.getByRole("link", { name: "Tráfego pago" })).toBeTruthy();
  expect(marketing.queryByRole("link", { name: "DRE" })).toBeNull();
  cleanup();
  const administrador = renderMenu("administrador", "/mimo");
  expect(administrador.getByRole("link", { name: "Tele-venda" })).toBeTruthy();
  expect(administrador.queryByRole("link", { name: "DRE" })).toBeNull();
  cleanup();
  const vendedor = renderMenu("vendedor", "/mimo");
  expect(vendedor.queryByRole("button", { name: "Dashboard" })).toBeNull();
  expect(vendedor.getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe("/mimo");
});

it("deixa no menu só uma entrada por assunto de vendas e marca a página que mora dentro de outra", () => {
  const links = (caminho: string) => {
    const menu = renderMenu("administrador", caminho);
    const r = menu.getAllByRole("link").map((l) => l.textContent);
    cleanup();
    return r;
  };
  const dashboard = ["Tele-venda", "Tráfego pago", "Distribuidor Regional", "Site", "Vendas por canal"];
  expect(links("/mimo")).toEqual(dashboard);
  // Canais sem integração e Relatórios continuam abrindo, sem item próprio.
  expect(links("/mimo/canal-amazon")).toEqual(dashboard);
  expect(links("/mimo/relatorios")).toEqual(dashboard);
  const comercial = [
    "Leads",
    "Carteira",
    "Árvore Comercial",
    "Condições comerciais",
    "Representantes comerciais",
    "Candidatos a representante",
  ];
  expect(links("/mimo/leads")).toEqual(comercial);
  expect(links("/mimo/perdas")).toEqual(comercial);
});

it("abre somente um grupo por vez", () => {
  const menu = renderMenu("administrador", "/mimo/leads");
  const comercial = grupo(menu, "Comercial");
  const marketing = grupo(menu, "Marketing");

  expect(comercial.getAttribute("aria-expanded")).toBe("true");
  expect(marketing.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(marketing);

  expect(marketing.getAttribute("aria-expanded")).toBe("true");
  expect(comercial.getAttribute("aria-expanded")).toBe("false");
  expect(menu.queryByRole("link", { name: "Leads" })).toBeNull();
  expect(menu.getByRole("link", { name: "Campanhas" })).toBeTruthy();
});

it("descarta a escolha manual ao navegar e voltar para a pagina anterior", () => {
  estado.papel = "administrador";
  estado.caminho = "/mimo/leads";
  const Layout = Route.options.component!;
  const queryClient = new QueryClient();
  const conteudo = () => (
    <QueryClientProvider client={queryClient}>
      <Layout />
    </QueryClientProvider>
  );
  const tela = render(conteudo());
  const menu = () => within(screen.getByRole("navigation"));

  fireEvent.click(grupo(menu(), "Marketing"));
  expect(grupo(menu(), "Marketing").getAttribute("aria-expanded")).toBe("true");

  estado.caminho = "/mimo/campanhas";
  tela.rerender(conteudo());
  expect(grupo(menu(), "Marketing").getAttribute("aria-expanded")).toBe("true");

  estado.caminho = "/mimo/leads";
  tela.rerender(conteudo());
  expect(grupo(menu(), "Comercial").getAttribute("aria-expanded")).toBe("true");
  expect(grupo(menu(), "Marketing").getAttribute("aria-expanded")).toBe("false");
});

it("expande o grupo no link direto para a Liderança de marketing", () => {
  const menu = renderMenu("lider_marketing", "/mimo/campanha-desenhos");
  expect(grupo(menu, "Marketing").getAttribute("aria-expanded")).toBe("true");
  expect(menu.getByRole("link", { name: "Campanha de desenhos" })).toBeTruthy();
});

it("mantém o catálogo de campanhas do vendedor sem exibir os desenhos", () => {
  const menu = renderMenu("vendedor", "/mimo/campanhas");
  expect(menu.getByRole("link", { name: "Campanhas" })).toBeTruthy();
  expect(menu.queryByRole("link", { name: "Campanha de desenhos" })).toBeNull();
});

it("mostra como link simples o grupo em que o cargo só abre uma página", () => {
  // Marketing só abre o Mapa do cérebro em Atendimento.
  const menu = renderMenu("marketing", "/mimo/campanhas");
  expect(menu.queryByRole("button", { name: "Atendimento" })).toBeNull();
  expect(menu.getByRole("link", { name: "Mapa do cérebro" }).getAttribute("href")).toBe(
    "/mimo/mapa-cerebro",
  );
  expect(menu.queryByRole("link", { name: "WhatsApp" })).toBeNull();
});

it("aplica o tema da marca só no escopo do painel quando a chave está ligada", () => {
  renderMenu("administrador", "/mimo");
  expect(document.documentElement.dataset.theme).toBe("mimo-marca");
  expect(document.querySelector("div.mimo-app")?.getAttribute("data-theme")).toBe("mimo-marca");
  expect(screen.getByAltText("MiMo. Esse Pode!").getAttribute("src")).toBe("/mimo/logo-marca.png");
  cleanup();
  expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
});

it("volta ao visual anterior, sem tema, logo ou fonte da marca, com a chave desligada", () => {
  estado.tema = false;
  renderMenu("administrador", "/mimo");
  expect(document.querySelector("[data-theme]")).toBeNull();
  expect(screen.queryByAltText("MiMo. Esse Pode!")).toBeNull();
  expect(screen.getByText("Esse Pode!")).toBeTruthy();
  expect(Route.options.head!({} as never)).toMatchObject({ links: [] });
});

it("mostra Análise de crédito em Gestão para vendedor e administrativo, nunca para marketing", () => {
  for (const papel of ["vendedor", "administrativo"] as const) {
    const menu = renderMenu(papel, "/mimo/analise-credito");
    expect(grupo(menu, "Gestão").getAttribute("aria-expanded")).toBe("true");
    expect(menu.getByRole("link", { name: "Análise de crédito" }).getAttribute("href")).toBe(
      "/mimo/analise-credito",
    );
    cleanup();
  }
  const menu = renderMenu("marketing", "/mimo/meta-ads");
  expect(menu.queryByRole("link", { name: "Análise de crédito" })).toBeNull();
});

it("mostra Condições comerciais em Comercial para quem vende ou fatura, nunca para marketing", () => {
  const vendedor = renderMenu("vendedor", "/mimo/condicoes-comerciais");
  expect(grupo(vendedor, "Comercial").getAttribute("aria-expanded")).toBe("true");
  expect(vendedor.getByRole("link", { name: "Condições comerciais" }).getAttribute("href")).toBe(
    "/mimo/condicoes-comerciais",
  );
  cleanup();
  // O Administrativo só abre essa página do Comercial: vira link simples.
  const administrativo = renderMenu("administrativo", "/mimo");
  expect(administrativo.queryByRole("button", { name: "Comercial" })).toBeNull();
  expect(administrativo.getByRole("link", { name: "Condições comerciais" })).toBeTruthy();
  cleanup();
  const marketing = renderMenu("marketing", "/mimo/meta-ads");
  expect(marketing.queryByRole("link", { name: "Condições comerciais" })).toBeNull();
});

it("mostra Mapa do cérebro em Atendimento para todos os cargos; só a gestão atualiza", () => {
  for (const papel of PAPEIS_MIMO) {
    const menu = renderMenu(papel, "/mimo/mapa-cerebro");
    expect(menu.getByRole("link", { name: "Mapa do cérebro" }).getAttribute("href")).toBe(
      "/mimo/mapa-cerebro",
    );
    cleanup();
  }
  expect(PAPEIS_MIMO.filter(atualizaMapaCerebro)).toEqual(["administrador", "gestor"]);
});

const botaoMenu = () => screen.getByRole("button", { name: /^(Recolher|Expandir) menu$/ });

it("em Leads o menu começa recolhido, com nome acessível e grupo atual marcado; nas outras páginas, aberto", () => {
  localStorage.clear();
  const leads = renderMenu("vendedor", "/mimo/leads");
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("false");
  expect(botaoMenu().getAttribute("aria-controls")).toBe(screen.getByRole("navigation").id);
  expect(grupo(leads, "Comercial").getAttribute("aria-expanded")).toBe("false");
  expect(grupo(leads, "Comercial").getAttribute("aria-current")).toBe("true");
  expect(grupo(leads, "Gestão").getAttribute("aria-current")).toBeNull();
  expect(leads.queryByRole("link", { name: "Leads" })).toBeNull();
  // Um no menu, outro na barra do celular.
  expect(screen.getAllByRole("button", { name: "Sair" })).toHaveLength(2);
  cleanup();
  renderMenu("vendedor", "/mimo/carteira");
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("true");
});

it("recolhe, expande e lembra a escolha de Leads sem mudar a das outras páginas", () => {
  localStorage.clear();
  renderMenu("vendedor", "/mimo/leads");
  fireEvent.click(botaoMenu());
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("true");
  cleanup();
  const menu = renderMenu("vendedor", "/mimo/leads");
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("true");
  expect(menu.getByRole("link", { name: "Leads" })).toBeTruthy();
  cleanup();
  renderMenu("vendedor", "/mimo/carteira");
  fireEvent.click(botaoMenu());
  cleanup();
  renderMenu("vendedor", "/mimo/pedidos");
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("false");
  cleanup();
  renderMenu("vendedor", "/mimo/leads");
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("true");
});

it("clicar num grupo recolhido abre o menu nele, sem gravar como escolha", () => {
  localStorage.clear();
  const menu = renderMenu("vendedor", "/mimo/leads");
  fireEvent.click(grupo(menu, "Comercial"));
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("true");
  expect(grupo(menu, "Comercial").getAttribute("aria-expanded")).toBe("true");
  expect(menu.getByRole("link", { name: "Carteira" })).toBeTruthy();
  expect(localStorage.getItem("mimo:menu-recolhido")).toBeNull();
  fireEvent.click(botaoMenu());
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("false");
});

it("no celular o menu segue como sempre, sem recolher", () => {
  localStorage.clear();
  const largura = window.innerWidth;
  window.innerWidth = 390;
  try {
    const menu = renderMenu("vendedor", "/mimo/leads");
    expect(grupo(menu, "Comercial").getAttribute("aria-expanded")).toBe("true");
    expect(menu.getByRole("link", { name: "Leads" })).toBeTruthy();
  } finally {
    window.innerWidth = largura;
  }
});

it.each(["não é json", "null", "7"])("ignora escolha inválida guardada no navegador (%s)", (valor) => {
  localStorage.setItem("mimo:menu-recolhido", valor);
  renderMenu("vendedor", "/mimo/leads");
  expect(botaoMenu().getAttribute("aria-expanded")).toBe("false");
});

it("em Leads nada flutua: o feedback vai para o menu, e a fila fechada continua fechada na volta", () => {
  estado.papel = "vendedor";
  const Layout = Route.options.component!;
  const client = new QueryClient();
  const abrir = (caminho: string) => {
    estado.caminho = caminho;
    return (
      <QueryClientProvider client={client}>
        <Layout />
      </QueryClientProvider>
    );
  };
  const feedbackNoMenu = () =>
    !!screen.getByRole("button", { name: "Dar feedback" }).closest("aside");
  const { rerender } = render(abrir("/mimo/carteira"));
  expect(feedbackNoMenu()).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Fila flutuante, 0 dispensados" }));

  rerender(abrir("/mimo/leads"));
  expect(feedbackNoMenu()).toBe(true);
  expect(screen.queryByRole("button", { name: /^Fila flutuante/ })).toBeNull();

  rerender(abrir("/mimo/carteira"));
  expect(feedbackNoMenu()).toBe(false);
  expect(screen.getByRole("button", { name: "Fila flutuante, 1 dispensados" })).toBeTruthy();
});

it("no menu recolhido, a dica aparece no grupo visível e nunca no subitem escondido", () => {
  localStorage.setItem("mimo:menu-recolhido", '{"leads":true}');
  const menu = renderMenu("administrador", "/mimo/leads");
  fireEvent.focus(grupo(menu, "Comercial"));
  expect(screen.getByRole("tooltip").textContent).toBe("Comercial");
  cleanup();
  renderMenu("administrador", "/mimo/leads");
  fireEvent.focus(document.querySelector('a[href="/mimo/vendas-por-canal"]')!);
  expect(screen.queryByRole("tooltip")).toBeNull();
});
