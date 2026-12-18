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
const ROBO = "Agradecemos seu contato. Em breve retornaremos.";
const msg = (n: number, texto = "Pode me mandar o catálogo?") => ({ conversa_id: `c${n}`, texto });
const conversa = (n: number, extra: object = {}) => ({
  id: `c${n}`,
  envio_id: `e${n}`,
  unidade_id: `u${n}`,
  origem_id: null,
  contato_compras: null,
  vinculo_id: "chip-a",
  created_at: `2026-12-1${n}T12:00:00Z`,
  ...extra,
});

it("recebe quem respondeu; robô da loja, SAIR, sem interesse e já no mês ficam fora", () => {
  const r = montarDestinosMensal(
    {
      unidades: [
        unidade("u1"),
        unidade("u2"),
        unidade("u3"),
        unidade("u4", "Sem interesse"),
        unidade("u5"),
        unidade("u6"),
        unidade("u8"),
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
        conversa(8),
      ],
      mensagens: [msg(1), msg(2), msg(3), msg(4), msg(5), msg(6), msg(7), msg(8, ROBO)],
      envios: [...[1, 2, 3, 4, 6, 8].map((n) => envio(n)), envio(5, "2027-01-01")],
      // Saída gravada sem o nono dígito.
      saidas: [tel(3).slice(0, 4) + tel(3).slice(5)],
    },
    semFiltro,
    "2027-01-04",
    "chip-a",
  );
  expect(r.destinos.map((d) => [d.unidade_id, d.telefone, d.nome, d.contato_id])).toEqual([
    ["u6", "5511990000099", "Ana", null],
    ["u2", tel(2), "Contato 2", "k2"],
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
    mensagens: [msg(6), msg(7)],
    envios: [envio(6)],
    saidas: [],
  };
  expect(montarDestinosMensal(base, semFiltro, "2027-01-04", "chip-a").destinos).toMatchObject([
    { telefone: "5511998887777", nome: "Ana", contato_id: null },
  ]);
  expect(
    montarDestinosMensal(base, { ...semFiltro, rede: "Outra" }, "2027-01-04", "chip-a").destinos,
  ).toEqual([]);
});

it("só sai pelo chip que recebeu a resposta e conta quem respondeu a outro", () => {
  const base = {
    unidades: [unidade("u1"), unidade("u2"), unidade("u3")],
    conversas: [
      conversa(1),
      conversa(2, { vinculo_id: "chip-b" }),
      // Só o robô respondeu, mas a equipe marcou que a loja autorizou.
      conversa(3, { autorizou_em: "2026-12-18T12:00:00Z" }),
    ],
    mensagens: [msg(1), msg(2), msg(3, ROBO)],
    envios: [envio(1), envio(2), envio(3)],
    saidas: [],
  };
  const a = montarDestinosMensal(base, semFiltro, "2027-01-04", "chip-a");
  expect(a.destinos.map((d) => d.unidade_id).sort()).toEqual(["u1", "u3"]);
  expect(a.outroChip).toBe(1);
  const b = montarDestinosMensal(base, semFiltro, "2027-01-04", "chip-b");
  expect(b.destinos.map((d) => d.unidade_id)).toEqual(["u2"]);
  expect(b.outroChip).toBe(2);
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
