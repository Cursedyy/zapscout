import { beforeEach, expect, it, vi } from "vitest";
import {
  configInicialAgente, INICIO_SEM_NEGOCIO_AGENTE, respostaDeterministicaAgente, RESUMO_META_AGENTE,
  type ConfigAgente, type DadosAgente, type MensagemAgente, type ResultadoAgente,
} from "./mimo-agente";
import { FORMULARIO_INFLUENCER_AGENTE, FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import {
  ABERTURA_AGENTE, PERGUNTA_ASSUNTO_AGENTE, PERGUNTA_NOME_AGENTE, PERGUNTA_RAMO_AGENTE, PERGUNTA_UF_REVENDA_AGENTE,
  textoOpcaoAgente,
} from "./mimo-agente-opcoes";

// Revisão de 21 e 22/12/2026: cada caso é uma conversa inteira pelo worker, no orgânico e no Meta Ads.
const f = vi.hoisted(() => ({ fila: vi.fn(), modelo: vi.fn(), leitura: vi.fn(), processar: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => {
  const consulta: Record<string, unknown> = {};
  for (const metodo of ["select", "eq", "not", "order", "limit"]) consulta[metodo] = () => consulta;
  consulta.maybeSingle = async () => ({ data: null, error: null });
  return { supabaseAdmin: { from: () => consulta, storage: { from: () => ({}) } } };
});
vi.mock("./mimo-agente-db.server", () => ({ workerAgente: f.fila }));
vi.mock("./mimo-agente-revenda.server", () => ({ lerFichaRevendaAgente: async () => null }));
vi.mock("./mimo-agente-modelo.server", () => ({
  gerarRespostaAgente: f.modelo, lerRespostaMetaAgente: f.leitura, chamarModeloAgente: vi.fn(), TEMPO_MODELO_AGENTE_MS: 1000,
}));
vi.mock("./mimo-cerebro-mcp.server", () => ({ lerCerebroMcp: async () => [] }));
vi.mock("./mimo-agente-aprendizado.server", () => ({ lerAprendizadoAgente: vi.fn() }));
vi.mock("./mimo-agente-processador.server", () => ({ processarRespostaAgente: f.processar }));
vi.mock("./mimo-whatsapp-remetente.server", () => ({ obterRemetenteAgente: async () => "token-sintetico" }));
vi.mock("./uazapi.server", () => ({
  uazSendText: vi.fn(), uazSendMenu: vi.fn(), uazSendMedia: vi.fn(), uazPresence: vi.fn(),
  uazBuscarMensagemRecebida: vi.fn(), uazBaixarImagem: vi.fn(),
}));
import { executarAgenteMimo } from "./mimo-agente-worker.server";
import type { DependenciasAgente } from "./mimo-agente-processador.server";

const id = "00000000-0000-4000-8000-000000000001";
const config = { ...configInicialAgente, varejo: { url: "https://www.mimoessepode.com.br/", cupom: "MIMOCONSULTOR", cupomAutoaplicado: false, revisado: true } };
const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const toque = (opcao: string) => textoOpcaoAgente(opcao)!;
type Canal = "orgânico" | "Meta";
const canais: Canal[] = ["orgânico", "Meta"];
const nosDois = <T,>(casos: T[]) => canais.flatMap((canal) => casos.map((caso) => ({ canal, caso })));

/** Envia as falas uma a uma pelo worker; o que ele responde entra no histórico e nos dados da conversa. */
async function conversar(canal: Canal, falas: string[], inicio: MensagemAgente[] = [u("Oi"), a(ABERTURA_AGENTE)], dados: DadosAgente = {}) {
  const mensagens = [...inicio];
  const enviadas: (ResultadoAgente | null)[] = [];
  const cancelamentos: unknown[] = [];
  let resumo = canal === "Meta" ? RESUMO_META_AGENTE : "";
  for (const fala of falas) {
    mensagens.push(u(fala));
    f.fila.mockImplementation(async (acao: string, p?: { motivo?: string }) => acao === "cancelar" ? cancelamentos.push(p?.motivo ?? "") : acao === "reservar" ? {
      id, reserva: id, empresa: id, conversa: id, telefone: "5511988887777", vinculo: id, config, dados, resumo, mensagens: [...mensagens],
      encerramentoRevenda: true, parceriaInfluencia: true, representacao: true,
    } : true);
    let r: ResultadoAgente | null = null;
    f.processar.mockImplementation(async (d: DependenciasAgente) => { r = await d.gerar(); if (!r) await d.concluir("cancelar"); });
    await executarAgenteMimo();
    r = r as ResultadoAgente | null;
    enviadas.push(r);
    if (r) { mensagens.push(a(r.resposta)); dados = r.dados; resumo = r.resumo; }
  }
  return { enviadas, ultima: enviadas.at(-1) ?? null, dados, mensagens, cancelamentos };
}
beforeEach(() => {
  vi.resetAllMocks();
  // Sem modelo: o orgânico fica só com as regras do servidor e a contingência; no Meta as regras fixas leem a resposta.
  f.leitura.mockResolvedValue(null);
  f.modelo.mockImplementation(async (c: ConfigAgente, m: MensagemAgente[], d: DadosAgente) => {
    const r = respostaDeterministicaAgente(c, m, d);
    if (!r) throw Error("gateway_indisponivel");
    return r;
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const temNegocio = [
  "Tenho uma loja e quero trabalhar com a MiMo",
  "Sou distribuidor e quero trabalhar com vocês",
  "Queremos trabalhar com a MiMo, somos uma rede de mercados",
  "Tenho uma academia e quero começar a vender os produtos de vocês",
  "Bom dia! Somos uma rede de lojas e queremos trabalhar com vocês",
  "Não tenho loja, sou revendedora autônoma",
];
it.each(nosDois(temNegocio))("$canal: quem tem negócio segue na revenda, na 1ª mensagem ou no menu: $caso", async ({ canal, caso }) => {
  expect((await conversar(canal, [caso], [])).ultima?.resposta).toContain(PERGUNTA_ASSUNTO_AGENTE);
  expect((await conversar(canal, [caso])).ultima?.resposta).toBe(PERGUNTA_NOME_AGENTE);
});
it.each(nosDois(["Não tenho loja física, faço marmitas por encomenda", "Não tenho loja, trabalho com vendas online"]))(
  "$canal: no meio da qualificação, dizer que não tem loja não encerra: $caso", async ({ canal, caso }) => {
    const { ultima } = await conversar(canal, [toque("mimo_perfil_outro_negocio"), "Ana", "SP", caso]);
    expect(ultima?.resposta.startsWith(INICIO_SEM_NEGOCIO_AGENTE)).toBe(false);
    expect(ultima?.dados).toMatchObject({ nome: { valor: "Ana" }, cidade_uf: { valor: "SP" } });
  });
it.each(nosDois(["Eu sou distribuidor, tenho empresa sim", "tenho uma academia"]))(
  "$canal: depois da saída, o negócio declarado traz a revenda de volta: $caso", async ({ canal, caso }) => {
    const { enviadas, ultima } = await conversar(canal, ["Não tenho empresa", caso]);
    expect(enviadas[0]?.resposta.startsWith(INICIO_SEM_NEGOCIO_AGENTE)).toBe(true);
    expect(ultima?.resposta).toBe(PERGUNTA_NOME_AGENTE);
  });
it.each(nosDois(["Não tenho empresa", "Procuro trabalho", "estou desempregada, quero começar um negócio", "Quero começar a revender"]))(
  "$canal: quem não vende nada hoje continua saindo: $caso", async ({ canal, caso }) => {
    const { ultima } = await conversar(canal, [caso]);
    expect(ultima?.resposta.startsWith(INICIO_SEM_NEGOCIO_AGENTE)).toBe(true);
    expect(ultima?.resposta).toContain(FORMULARIO_REPRESENTANTE_AGENTE);
  });

it.each(nosDois([
  "vendo online", "tenho um quiosque", "Tenho uma loja de roupas", "sou MEI", "vendo na feira", "tenho uma lojinha no Instagram",
  "Empório/naturais", "empório", "Mercado", "supermercado", "Padaria", "Farmácia/suplementos", "farmacia", "Outro negócio",
  "Distribuidor(a)", "distribuidora", "Loja", "revendedora",
]))("$canal: resposta escrita ao menu segue para o nome: $caso", async ({ canal, caso }) => {
  expect((await conversar(canal, [caso])).ultima?.resposta).toBe(PERGUNTA_NOME_AGENTE);
});
it("o ramo escrito no menu fica com a palavra do lead e não é perguntado de novo", async () => {
  const { enviadas, dados } = await conversar("Meta", ["Supermercado", "Ana", "SP"]);
  expect(enviadas.map((r) => r?.resposta)).toEqual([PERGUNTA_NOME_AGENTE, PERGUNTA_UF_REVENDA_AGENTE, "Seu atendimento seguirá com um consultor da MiMo."]);
  expect(dados.estabelecimento?.valor).toBe("Supermercado");
});
it.each(nosDois([
  ["Representante", FORMULARIO_REPRESENTANTE_AGENTE], ["Parceria/influência", FORMULARIO_INFLUENCER_AGENTE], ["influenciadora", FORMULARIO_INFLUENCER_AGENTE],
  ["Comprar para mim", "https://www.mimoessepode.com.br/"], ["Fornecedor", "Seu assunto é com a equipe de compras ou manutenção"],
]))("$canal: opção fora do perfil escrita no menu tem o destino dela: $caso.0", async ({ canal, caso: [texto, destino] }) => {
  expect((await conversar(canal, [texto])).ultima?.resposta).toContain(destino);
});

it.each(nosDois([
  "Tenho uma farmácia e quero ser representante", "Quero comprar para minha loja, tem representante aqui?",
  "Tenho um mercado, quero o contato do representante", "Gostaria de um representante para me atender, tenho mercado",
  "Quero revender, vocês têm representante aqui?",
]))("$canal: negócio ou revenda na mesma frase não recebe o formulário de representante: $caso", async ({ canal, caso }) => {
  for (const inicio of [undefined, []]) {
    const { ultima } = await conversar(canal, [caso], inicio);
    expect(ultima).toMatchObject({ estado: "agente" });
    expect(ultima?.resposta).not.toContain(FORMULARIO_REPRESENTANTE_AGENTE);
  }
});
it.each(nosDois([
  "Quero ser representante", "Sou representante comercial", "Trabalho com vendas e quero ser representante",
  "Sou representante comercial, vendo para mercados", "Sou MEI e quero ser representante", "Tenho uma empresa de representação e quero representar a marca",
]))("$canal: quem quer ser representante continua com o formulário: $caso", async ({ canal, caso }) => {
  expect((await conversar(canal, [caso])).ultima).toMatchObject({ resposta: FORMULARIO_REPRESENTANTE_AGENTE, estado: "pausada", motivo: "representacao" });
});

it.each(nosDois([
  ["maria silva", "maria silva"], ["Maria silva", "Maria silva"], ["ana paula", "ana paula"], ["joão pedro", "joão pedro"],
  ["Ana Paula de souza", "Ana Paula de souza"], ["Ana Paula 😊", "Ana Paula"], ["sou a ana", "ana"],
  ["[Transcrição de áudio]\nAna Paula.", "Ana Paula"], ["ok\nMaria Silva", "Maria Silva"], ["Me chamo joana dias", "joana dias"],
]))("$canal: o nome é lido como o lead escreve: $caso.0", async ({ canal, caso: [texto, nome] }) => {
  const { ultima } = await conversar(canal, [toque("mimo_perfil_mercado"), texto]);
  expect(ultima?.dados.nome?.valor).toBe(nome);
  expect(ultima?.resposta).toBe(PERGUNTA_UF_REVENDA_AGENTE);
});
it("Meta: nome não lido é pedido em outras palavras e o nome seguinte vale", async () => {
  for (const texto of ["pode ser", "espero resposta", "apertei errado sem querer", "vendo doces", "foi sem querer", "ok"]) {
    const { enviadas, dados } = await conversar("Meta", [toque("mimo_perfil_mercado"), texto, "Maria Silva"]);
    expect(enviadas[1]?.resposta).toBe("Pode me dizer o seu primeiro nome.");
    expect(enviadas[2]?.resposta).toBe(PERGUNTA_UF_REVENDA_AGENTE);
    expect(dados.nome?.valor).toBe("Maria Silva");
  }
});

it.each(nosDois([["Campinas", "Não identifiquei o estado de Campinas. Pode me dizer a sigla do estado?"],
  ["Belo Horizonte", "Não identifiquei o estado de Belo Horizonte. Pode me dizer a sigla do estado?"],
  ["em todo o Brasil", "Não consegui identificar o estado. Me diga onde vai vender. Pode ser só a sigla do estado."],
  ["Moro em Campinas", "Não consegui identificar o estado. Me diga onde vai vender. Pode ser só a sigla do estado."]]))(
  "$canal: resposta sem o estado recebe o esclarecimento e a sigla resolve: $caso.0", async ({ canal, caso: [texto, esclarecimento] }) => {
    const { enviadas, dados } = await conversar(canal, [toque("mimo_perfil_mercado"), "Ana", texto, "SP"]);
    expect(enviadas[2]?.resposta).toBe(esclarecimento);
    expect(dados.cidade_uf?.valor).toMatch(/SP$/);
    expect(enviadas[3]?.resposta).not.toContain("estado");
  });
it("Meta: na pergunta de estado e ramo, a cidade sozinha não encerra nem se repete", async () => {
  const { enviadas, dados } = await conversar("Meta", [toque("mimo_perfil_outro_negocio"), "Ana", "Curitiba", "Curitiba", "PR"]);
  const respostas = enviadas.map((r) => r?.resposta);
  expect(respostas[1]).toBe("Em qual estado você atua e qual é o seu ramo de atividade?");
  expect(respostas[2]).toBe("Não identifiquei o estado de Curitiba. Pode me dizer a sigla do estado?");
  // A cidade confirmada sem estado ainda não basta para o grupo de vendas.
  expect(enviadas[3]).toMatchObject({ encaminhar: false });
  expect(respostas[4]).toBe(PERGUNTA_RAMO_AGENTE);
  expect(dados.cidade_uf?.valor).toContain("PR");
});

const passos: { passo: string; falas: string[] }[] = [
  { passo: "menu", falas: [] },
  { passo: "nome", falas: [toque("mimo_perfil_mercado")] },
  { passo: "estado", falas: [toque("mimo_perfil_mercado"), "Ana"] },
  { passo: "ramo", falas: [toque("mimo_quero_distribuir"), "Ana", "SP"] },
];
it.each(nosDois(passos))("$canal: texto que o robô não entende nunca fica sem resposta: $caso.passo", async ({ canal, caso }) => {
  for (const texto of ["ok", "👍", "aham", "vou ver aqui"]) {
    const { enviadas, cancelamentos } = await conversar(canal, [...caso.falas, texto, texto, texto]);
    expect(enviadas.every((r) => !!r?.resposta), `${texto}: ${JSON.stringify(enviadas.map((r) => r?.resposta))}`).toBe(true);
    expect(cancelamentos).toEqual([]);
  }
});
it.each(nosDois(["Oi", "Agradecemos sua mensagem. Não estamos disponíveis no momento, mas responderemos assim que possível."]))(
  "$canal: o que fica sem resposta diz o motivo na fila, para o lembrete contar: $caso", async ({ canal, caso }) => {
    const { enviadas, cancelamentos } = await conversar(canal, [caso]);
    expect(enviadas).toEqual([null]);
    expect(cancelamentos).toEqual(["repeticao"]);
  });
it.each(canais)("%s: a segunda saudação sem resposta recebe a pergunta de novo", async (canal) => {
  const { enviadas } = await conversar(canal, ["Oi", "Boa tarde"]);
  expect(enviadas[0]).toBeNull();
  expect(enviadas[1]?.resposta).toBe(PERGUNTA_ASSUNTO_AGENTE);
});

// A support notice reaches the group without name, state and branch, and is never a qualified lead (#409, #414).
it.each(nosDois(["Meu pedido não chegou, quero falar com um atendente", "quero falar com um atendente, meu pedido do site não chegou",
  "Comprei no site e veio quebrado, preciso falar com alguém"]))(
  "$canal: pedido com problema que também pede atendente é suporte: $caso", async ({ canal, caso }) => {
    for (const falas of [[caso], [toque("mimo_perfil_mercado"), "Ana", caso]]) {
      expect((await conversar(canal, falas)).ultima).toMatchObject({ estado: "humano", encaminhar: true, motivo: "suporte" });
    }
  });
it.each(canais)("%s: pedir vendedor para fechar o pedido continua sendo compra", async (canal) => {
  const { ultima } = await conversar(canal, [toque("mimo_perfil_mercado"), "Quero falar com um vendedor para fechar meu pedido"]);
  expect(ultima?.motivo).not.toBe("suporte");
  expect(ultima?.resposta).not.toContain("Sinto muito");
});
