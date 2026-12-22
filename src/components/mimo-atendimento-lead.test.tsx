// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { telefoneLegivel, type MimoLead } from "@/lib/mimo-leads";
import { ListaAtendimentoMimo, quandoContato } from "./mimo-atendimento-lead";

vi.mock("@/lib/mimo-leads.functions", () => ({}));
vi.mock("@/lib/mimo-comercial.functions", () => ({}));

const lead = {
  id: "lead-1",
  nome_empresa: "Empório Teste",
  nome_contato: "Empório Teste",
  telefone: "5500000000001",
  telefone_normalizado: "5500000000001",
  etapa: "novo",
  qualificacao: "pendente",
  responsavel_id: "vendas",
  ultimo_contato_whatsapp_em: null,
} as unknown as MimoLead;

function linha(extra: Partial<MimoLead>) {
  render(
    <ListaAtendimentoMimo
      leads={[{ ...lead, ...extra }]}
      membros={{ vendas: "Vendas" }}
      funil={false}
      onSelect={vi.fn()}
      onPrepare={vi.fn()}
    />,
  );
  return within(screen.getByRole("button"));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each(["Empório Teste", " empório TESTE ", ""])(
  "com o contato %j, o nome aparece uma vez e a segunda linha é o telefone",
  (nome_contato) => {
    const item = linha({ nome_contato });
    expect(item.getAllByText(/empório teste/i)).toHaveLength(1);
    expect(item.getByText("+55 (00) 00000-0001")).toBeTruthy();
  },
);

it("contato diferente da empresa continua na segunda linha", () => {
  const item = linha({ nome_contato: "Cliente A" });
  expect(item.getByText("Cliente A")).toBeTruthy();
  expect(item.queryByText(/\+55/)).toBeNull();
});

it.each([
  ["sem telefone", { telefone: "", telefone_normalizado: null }],
  // O WhatsApp sem nome de perfil entra com o número no nome da empresa.
  ["com o número no lugar do nome", { nome_empresa: "5500000000001", nome_contato: "" }],
])("lead %s mostra o responsável", (_caso, extra) => {
  const item = linha(extra);
  expect(item.getByText("Vendas")).toBeTruthy();
  expect(item.queryByText(/\+55/)).toBeNull();
});

it("a linha mostra a hora do contato de hoje", () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T01:30:00Z") });
  const ultimo_contato_whatsapp_em = "2026-12-22T17:05:00+00:00";
  const hora = linha({ ultimo_contato_whatsapp_em }).getByText("14:05");
  expect(hora.getAttribute("datetime")).toBe(ultimo_contato_whatsapp_em);
});

// 23/12 à 1h30 em UTC ainda é 22/12 às 22h30 em São Paulo.
it.each([
  ["hoje, embora ontem em UTC", "2026-12-22T17:05:00Z", "2026-12-23T01:30:00Z", "14:05"],
  ["hoje, logo depois da meia-noite", "2026-12-22T03:05:00Z", "2026-12-22T15:00:00Z", "00:05"],
  ["ontem, embora hoje em UTC", "2026-12-22T02:00:00Z", "2026-12-22T15:00:00Z", "21 de dez."],
  ["mesmo dia de outro ano", "2025-12-22T17:05:00Z", "2026-12-22T18:00:00Z", "22 de dez."],
])("quandoContato em São Paulo: %s", (_caso, iso, agora, texto) => {
  expect(quandoContato(iso, new Date(agora))).toBe(texto);
});

it.each([
  ["celular", "5500900000001", "+55 (00) 90000-0001"],
  ["fixo", "550030000001", "+55 (00) 3000-0001"],
  ["de outro país", "12025550123", "+12025550123"],
  ["sem dígitos", "não informado", "não informado"],
])("telefoneLegivel: %s", (_caso, numero, texto) => {
  expect(telefoneLegivel(numero)).toBe(texto);
});
