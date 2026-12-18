import { expect, it } from "vitest";
import {
  campanhaAgendada,
  campanhaProspeccaoSchema,
  inicioProximoMes,
  montarDestinosMensal,
} from "./mimo-prospeccao";

const semFiltro = { rede: "", grupo: "", uf: "", classe: "" as const };
const tel = (n: number) => `55119${90000000 + n}`;
const unidade = (id: string, situacao = "Em contato", rede = "Rede A") => ({
  id,
  nome: `Loja ${id}`,
  rede,
  grupo: "",
  uf: "SP",
  classe: "",
  situacao,
});
const envio = (n: number, mes: string | null = null) => ({
  id: `e${n}`,
  telefone: tel(n),
  nome: `Contato ${n}`,
  contato_id: `k${n}`,
  mes,
});
const conversa = (n: number, extra: object = {}) => ({
  id: `c${n}`,
  envio_id: `e${n}`,
  unidade_id: `u${n}`,
  origem_id: null,
  contato_compras: null,
  created_at: `2026-12-1${n}T12:00:00Z`,
  ...extra,
});

it("recebe quem respondeu de verdade; SAIR, sem interesse, automática e já no mês ficam fora", () => {
  const r = montarDestinosMensal(
    {
      unidades: [
        unidade("u1"),
        unidade("u2"),
        unidade("u3"),
        unidade("u4", "Sem interesse"),
        unidade("u5"),
        unidade("u6"),
      ],
      conversas: [
        conversa(1),
        conversa(2),
        conversa(3),
        conversa(4),
        conversa(5),
        // A loja u6 indicou a compradora, que respondeu: vai para ela, não para a loja.
        conversa(6, { contato_compras: { nome: "Ana", telefone: "551190000099" } }),
        conversa(7, { envio_id: "e6", unidade_id: "u6", origem_id: "c6" }),
      ],
      mensagens: [
        { conversa_id: "c1", texto: "Oi, sou eu mesma" },
        { conversa_id: "c2", texto: "Agradecemos seu contato! Em breve retornaremos." },
        { conversa_id: "c3", texto: "Bom dia" },
        { conversa_id: "c4", texto: "Não temos interesse" },
        { conversa_id: "c5", texto: "Pode mandar" },
        { conversa_id: "c6", texto: "Fala com a Ana" },
        { conversa_id: "c7", texto: "[audio]" },
      ],
      envios: [envio(1), envio(2), envio(3), envio(4), envio(5, "2027-01-01"), envio(6)],
      // Saída gravada sem o nono dígito.
      saidas: [tel(3).slice(0, 4) + tel(3).slice(5)],
    },
    semFiltro,
    "2027-01-04",
  );
  expect(r.destinos.map((d) => [d.unidade_id, d.telefone, d.nome, d.contato_id])).toEqual([
    ["u6", "5511990000099", "Ana", null],
    ["u1", tel(1), "Contato 1", "k1"],
  ]);
  expect(r).toMatchObject({ automaticas: 1, sairam: 1, semInteresse: 1, jaNoMes: 1 });
});

it("prefere a compradora que respondeu, completando o nono dígito do celular", () => {
  const base = {
    unidades: [unidade("u6")],
    conversas: [
      conversa(6, { contato_compras: { nome: "Ana", telefone: "551198887777" } }),
      conversa(7, { envio_id: "e6", unidade_id: "u6", origem_id: "c6" }),
    ],
    mensagens: [
      { conversa_id: "c6", texto: "Fala com a Ana" },
      { conversa_id: "c7", texto: "Oi, pode mandar" },
    ],
    envios: [envio(6)],
    saidas: [],
  };
  expect(montarDestinosMensal(base, semFiltro, "2027-01-04").destinos).toMatchObject([
    { telefone: "5511998887777", nome: "Ana", contato_id: null },
  ]);
  expect(
    montarDestinosMensal(base, { ...semFiltro, rede: "Outra" }, "2027-01-04").destinos,
  ).toEqual([]);
});

it("sugere o primeiro dia útil do mês que vem, sem 1º de janeiro", () => {
  expect(inicioProximoMes(new Date(2026, 11, 18))).toBe("2027-01-04");
  expect(inicioProximoMes(new Date(2027, 0, 31))).toBe("2027-02-01");
  expect(inicioProximoMes(new Date(2027, 3, 30))).toBe("2027-05-03");
});

it("fica agendada até o dia de início, no horário de São Paulo", () => {
  const c = { estado: "ativa", inicio: "2027-01-04" };
  expect(campanhaAgendada(c, new Date("2027-01-04T02:00:00Z"))).toBe(true);
  expect(campanhaAgendada(c, new Date("2027-01-04T12:00:00Z"))).toBe(false);
  expect(campanhaAgendada({ ...c, estado: "pausada" }, new Date("2026-12-20"))).toBe(false);
});

it("a campanha do mês exige o SAIR e não aceita preço; primeiro contato segue como era", () => {
  const d = {
    nome: "Janeiro",
    mensagem: "Olá! Novidades da MiMo deste mês.",
    vinculoId: crypto.randomUUID(),
    limiteDiario: 10,
    filtros: semFiltro,
  };
  const valida = (x: object) => campanhaProspeccaoSchema.safeParse({ ...d, ...x }).success;
  expect(valida({})).toBe(true);
  expect(valida({ inicio: "2027-01-04" })).toBe(false);
  expect(valida({ inicio: "2027-01-04", mensagem: `${d.mensagem} Responda SAIR.` })).toBe(true);
  expect(
    valida({ inicio: "2027-01-04", mensagem: "Kit por R$ 50. Responda SAIR para parar." }),
  ).toBe(false);
});
