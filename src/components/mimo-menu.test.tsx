// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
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
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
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
vi.mock("@/components/mimo-feedback-button", () => ({ MimoFeedbackButton: () => null }));
vi.mock("@/components/notification-bell", () => ({ NotificationBell: () => null }));
vi.mock("@/components/mimo-leads-espera", () => ({ MimoLeadsEspera: () => null }));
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

afterEach(() => {
  cleanup();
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
  const dashboard = ["Tele-venda", "Tráfego pago", "Site", "Vendas por canal"];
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
