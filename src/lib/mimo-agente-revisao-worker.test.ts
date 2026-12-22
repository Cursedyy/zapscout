import { beforeEach, expect, it, vi } from "vitest";
import {
  configInicialAgente, INICIO_SEM_NEGOCIO_AGENTE, respostaDeterministicaAgente, respostaMetaAgente, RESUMO_META_AGENTE,
  RETORNO_VAREJO_AGENTE, revisaoRespostaAgente,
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
  // Sem modelo: o orgânico fica só com as regras do servidor (com a mesma revisão de repetição do modelo real) e a
  // contingência; no Meta as regras fixas leem a resposta.
  f.leitura.mockResolvedValue(null);
  f.modelo.mockImplementation(async (c: ConfigAgente, m: MensagemAgente[], d: DadosAgente) => {
    const r = respostaDeterministicaAgente(c, m, d);
    if (!r || (r.estado === "agente" && revisaoRespostaAgente(m, r))) throw Error("gateway_indisponivel");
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
  "Quero revender, não tenho loja, trabalho em feirinhas de artesanato", "Queria ser revendedora, porém n tenho loja física",
  "Empório/naturais", "empório", "Mercado", "supermercado", "Padaria", "Farmácia/suplementos", "farmacia", "Outro negócio",
  "Distribuidor(a)", "distribuidora", "Loja", "revendedora",
]))("$canal: resposta escrita ao menu segue para o nome: $caso", async ({ canal, caso }) => {
  expect((await conversar(canal, [caso])).ultima?.resposta).toBe(PERGUNTA_NOME_AGENTE);
});
it.each(canais)("%s: \"Beleza\" na pergunta do ramo é o ramo, não um ok", async (canal) => {
  const { dados } = await conversar(canal, [toque("mimo_perfil_outro_negocio"), "Ana", "SP", "Beleza"]);
  expect(dados.estabelecimento?.valor).toBe("Beleza");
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
  "Eu faço representações de produtos importados", "Revender não, trabalho com representação somente",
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

it.each(nosDois([
  "Trabalho com divulgação no Instagram e fecho parceria com marcas", "Entrei em contato porque faço campanhas para marcas",
  "Só pra lojista ou autônomo também?", "Eu n tenho comércio",
]))("$canal: divulgar marcas, perguntar ou dizer que não tem comércio não vira revenda: $caso", async ({ canal, caso }) => {
  const { ultima, dados } = await conversar(canal, [caso]);
  expect(ultima?.resposta).toBeTruthy();
  expect(ultima?.resposta).not.toBe(PERGUNTA_NOME_AGENTE);
  expect(dados.revenda).toBeUndefined();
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

// Conversas inteiras: cada fala do lead e um trecho da resposta esperada (null = nada é enviado).
type Passo = [fala: string, esperado: string | null];
const SAIDA = INICIO_SEM_NEGOCIO_AGENTE, SITE = "Para consumo próprio, você pode comprar direto no nosso site", LEMBRETE = RETORNO_VAREJO_AGENTE;
const NOME = PERGUNTA_NOME_AGENTE, UF = "Em qual estado você", RAMO = PERGUNTA_RAMO_AGENTE, EXEMPLO = "Que tipo de produto ou serviço você vende";
const NEGOCIO = "Você já tem um negócio ou vai revender por conta própria?", MENU = "Sem problemas! Vamos de novo.", EQUIPE = "Vou encaminhar sua conversa à equipe";
const [mercado, emporio, outro, distribuir, consumo, fornecedor] = ["mimo_perfil_mercado", "mimo_perfil_emporio", "mimo_perfil_outro_negocio",
  "mimo_quero_distribuir", "mimo_consumo", "mimo_fornecedor"].map(toque);
const [jaTenho, contaPropria, naoVendo] = ["mimo_negocio_proprio", "mimo_conta_propria", "mimo_sem_negocio"].map(toque);
function roteiros(canal: Canal): [string, Passo[]][] {
  // Com nome, estado e ramo, o Meta passa ao consultor e o orgânico pergunta o pedido mínimo.
  const FIM = canal === "Meta" ? "Seu atendimento seguirá com um consultor da MiMo." : "Nosso pedido mínimo para revender";
  const ateRamo: Passo[] = [[outro, NOME], ["Ana", UF], ["SP", RAMO]];
  return [
    ...["Nenhum", "nada ainda", "vou começar agora", "Ainda não tenho"].map((x): [string, Passo[]] =>
      [`"${x}" ao ramo é quem não vende nada`, [...ateRamo, [x, SAIDA]]]),
    ...["to no aguardo", "obrigado", "pode ser", "espero resposta", "Estou começando agora", "to interessada", "Se puder me ajudar"].map((x): [string, Passo[]] =>
      [`"${x}" não vira ramo`, [...ateRamo, [x, EXEMPLO], ["Loja de roupas", FIM]]]),
    ["Outro negócio depois da saída volta à revenda", [["Estou desempregada", SAIDA], [outro, NOME], ["Ana", UF]]],
    ["Distribuidor(a) depois da saída volta à revenda", [["Não tenho empresa", SAIDA], [distribuir, NOME], ["Ana", UF]]],
    ["quem volta pelo Mercado e fala em representante segue na revenda", [["Estou desempregada", SAIDA], [mercado, NOME], ["Ana", UF],
      ["Quero ser representante", "Não consegui identificar o estado"]]],
    ["representante depois da saída recebe o formulário", [["Estou desempregada", SAIDA], ["Quero ser representante", FORMULARIO_REPRESENTANTE_AGENTE]]],
    ["insistir depois da saída recebe a pergunta do negócio: conta própria", [["Estou desempregada", SAIDA], ["Quero revender", NEGOCIO], [contaPropria, NOME]]],
    ["insistir depois da saída: já tem um negócio", [["Estou desempregada", SAIDA], ["Quero revender", NEGOCIO], [jaTenho, EXEMPLO], ["Loja de roupas", NOME]]],
    ["insistir depois da saída: escreve o negócio e fala em representante", [["Estou desempregada", SAIDA], ["Quero revender", NEGOCIO], ["Loja de roupas", NOME],
      ["Ana", UF], ["Quero ser representante", "Não consegui identificar o estado"]]],
    ["insistir depois da saída: ainda não vende", [["Estou desempregada", SAIDA], ["Quero revender", NEGOCIO], [naoVendo, LEMBRETE]]],
    ["consumidor que agradece não vai à equipe; problema no site vai", [[consumo, SITE], ["Ok", LEMBRETE], ["Obrigada", null], ["👍👍", null], ["Tentei abrir e não consegui", EQUIPE]]],
    ["desempregado que pergunta o preço e agradece não vai à equipe", [["Estou desempregada", SAIDA], ["Quais os preços?", LEMBRETE], ["valeu", null]]],
    ["consumidor que pergunta o preço recebe o site", [[consumo, SITE], ["Quanto custa a caixa?", LEMBRETE]]],
    ["distribuidor sem empresa sai na hora", [[distribuir, NOME], ["Ana", UF], ["SP", canal === "Meta" ? RAMO : "Qual é o ramo de atuação da sua distribuidora?"], ["Não tenho empresa ainda", SAIDA]]],
    ...["Sou professora", "do lar", "estudante", "aposentada"].map((x): [string, Passo[]] =>
      [`"${x}" que já tem um negócio diz qual é`, [...ateRamo, [x, NEGOCIO], [jaTenho, EXEMPLO], ["Loja de roupas", FIM]]]),
    ...["Quero ser representante, os produtos são sem lactose?", "Quero ser representante, vocês emitem boleto?", "Sou representante de produtos sem glúten e lactose"].map(
      (x): [string, Passo[]] => [x, [[x, FORMULARIO_REPRESENTANTE_AGENTE]]]),
    ...["tenho mercadinho", "tenho um mercado", "Tenho uma farmácia"].map((x): [string, Passo[]] =>
      [`"${x}" escrito no menu segue sem pergunta a mais`, [[x, NOME], ["Ana", UF], ["SP", FIM]]]),
    ["duas opções de revenda não são conflito", [["Quero revender", NOME], [mercado, "o seu primeiro nome"], ["Ana", UF]]],
    ["Mercado e Empório não são conflito", [[mercado, NOME], [emporio, "o seu primeiro nome"], ["Ana", UF]]],
    ["Mercado e parceria continuam pedindo uma escolha", [[mercado, NOME], ["Quero parceria como influenciador", "Recebi mais de uma resposta sua: Mercado e Parceria/influência"]]],
    ["fornecedor que agradece encerra", [[fornecedor, "Seu assunto é com a equipe de compras"], ["Ok, obrigado", null], [mercado, "escolha só uma opção"], ["Mercado", NOME]]],
    ["apertei errado recomeça e o representante recebe o formulário", [[mercado, NOME], ["Apertei errado", MENU], ["Quero ser representante", FORMULARIO_REPRESENTANTE_AGENTE]]],
    ["me enganei recomeça e o consumidor recebe o site", [[mercado, NOME], ["Me enganei na opção", MENU], [consumo, SITE]]],
    // No Meta a primeira saudação à pergunta do nome espera calada, como na abertura.
    ...["ok", "Quero saber mais", "Mercado São José", ...(canal === "Meta" ? [] : ["Boa tarde"])].map((x): [string, Passo[]] =>
      [`nome depois de "${x}" não vira cidade`, [[mercado, NOME], [x, "o seu primeiro nome"], ["Ana Paula", UF], ["SP", FIM]]]),
  ];
}
it.each(canais.flatMap((canal) => roteiros(canal).map(([caso, passos]) => ({ canal, caso, passos }))))("$canal: $caso", async ({ canal, passos }) => {
  const { enviadas } = await conversar(canal, passos.map(([fala]) => fala));
  passos.forEach(([fala, esperado], i) => {
    if (esperado === null) expect(enviadas[i], fala).toBeNull();
    else expect(enviadas[i]?.resposta ?? "(nada enviado)", fala).toContain(esperado);
    if (esperado === FORMULARIO_REPRESENTANTE_AGENTE) expect(enviadas[i], fala).toMatchObject({ estado: "pausada", motivo: "representacao" });
  });
});
it.each(["não tenho distribuidora", "ainda não tenho", "Não sou distribuidor"])("distribuidor que responde %s recebe o menu de novo e nunca fica sem resposta", async (texto) => {
  const { enviadas } = await conversar("orgânico", [distribuir, "Ana", "SP", texto, distribuir, texto]);
  expect(enviadas[3]?.resposta).toContain(`${MENU} Não precisa ter distribuidora.`);
  expect(enviadas.every((r) => !!r?.resposta)).toBe(true);
});

// "to", "se" e "pa" abrindo a frase não são Tocantins, Sergipe nem Pará, e nunca apagam o estado já informado.
it.each(["to pensando", "Tô pensando", "to interessada sim", "to sem dinheiro agora", "se for possível parcelar"])("depois do mínimo, o estado informado continua valendo: %s", async (texto) => {
  const { dados, enviadas } = await conversar("orgânico", [mercado, "Ana", "SP", texto, "Sim"]);
  expect(dados.cidade_uf?.valor).toBe("SP");
  expect(enviadas.slice(3).map((r) => r?.resposta).join(" ")).not.toContain("estado");
});
it.each(nosDois(["to interessada", "se puder me ajudar"]))("$canal: na pergunta do ramo, o estado informado continua valendo: $caso", async ({ canal, caso }) => {
  const { dados } = await conversar(canal, [outro, "Ana", "SP", caso]);
  expect(dados.cidade_uf?.valor).toBe("SP");
  expect(dados.estabelecimento).toBeUndefined();
});

// O texto do anúncio nunca é o perfil: a primeira resposta é a saudação com o menu e ele não segura quem está fora do perfil.
it.each(nosDois(["Olá! Tenho um empório e quero os produtos MiMo.", "Tenho uma farmácia e quero revender MiMo", "Sou dono de mercado e quero os produtos",
  "Olá! Quero saber os preços", "Quanto custa?"]))("$canal: a 1ª mensagem recebe a saudação com o menu, sem promessa: $caso", async ({ canal, caso }) => {
  for (const [resposta, esperado] of [[consumo, SITE], ["Estou desempregada", SAIDA], ["quero ser representante", FORMULARIO_REPRESENTANTE_AGENTE], [outro, NOME]]) {
    const { enviadas, ultima } = await conversar(canal, [caso, resposta], []);
    expect(enviadas[0]?.resposta).not.toContain("consultor");
    expect(enviadas[0]?.resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
    expect(enviadas[0]?.resposta).toContain("Aqui é o atendimento da MiMo.");
    expect(ultima?.resposta).toContain(esperado);
  }
});
it.each(nosDois(["Oi, me chamo Ana e quero revender", "Oi, meu nome é Ana e quero revender"]))("$canal: o nome da 1ª mensagem não é perguntado de novo: $caso", async ({ canal, caso }) => {
  const { enviadas, dados } = await conversar(canal, [caso, mercado], []);
  expect(enviadas[0]?.resposta).toBe(ABERTURA_AGENTE);
  expect(enviadas[1]?.resposta).toBe(PERGUNTA_UF_REVENDA_AGENTE);
  expect(dados.nome?.valor).toBe("Ana");
});

it.each(["Tem desconto no Pix?", "Quanto custa a caixa?"])("quem tem negócio, recusou o mínimo e pergunta o preço continua indo à equipe: %s", async (texto) => {
  const { enviadas, ultima } = await conversar("orgânico", [mercado, "Ana", "SP", "Não", texto]);
  expect(enviadas[3]?.resposta).toContain(SITE);
  expect(ultima).toMatchObject({ encaminhar: true, estado: "humano", motivo: "condicao_comercial" });
});
it("o negócio salvo pelo modelo também segura a revenda de quem fala em representante", async () => {
  const inicio = [u("Oi"), a(ABERTURA_AGENTE), u("Aqui é uma hamburgueria"), a(PERGUNTA_NOME_AGENTE)];
  const hamburgueria = { estabelecimento: { valor: "hamburgueria", evidencia: "Aqui é uma hamburgueria" } };
  expect((await conversar("orgânico", ["quero ser representante"], inicio)).ultima?.resposta).toContain(FORMULARIO_REPRESENTANTE_AGENTE);
  expect((await conversar("orgânico", ["quero ser representante"], inicio, hamburgueria)).ultima?.resposta).not.toContain(FORMULARIO_REPRESENTANTE_AGENTE);
});

it.each([["Quero distribuir", distribuir], ["Tenho um mercado e quero revender", mercado]])("Meta: a escolha de revenda fica nos dados do lead: %s", async (valor, opcao) => {
  const { ultima, dados } = await conversar("Meta", [opcao, "Ana", "SP, alimentos naturais"]);
  expect(ultima).toMatchObject({ encaminhar: true, estado: "humano" });
  expect(dados.revenda?.valor).toBe(valor);
});
// O modelo leu a resposta e não achou o ramo: a regra fixa não pode devolvê-lo pela memória do mesmo turno.
it.each(["Curitiba", "cidade registro", "espero resposta", "Campinas e região", "Atendo todo o Brasil"])("Meta: o ramo que o modelo não leu não entra pela regra fixa: %s", async (texto) => {
  f.leitura.mockResolvedValue({ dados: {}, ofertaTerceiros: false });
  const { ultima, dados } = await conversar("Meta", [texto], [u("Oi"), a(ABERTURA_AGENTE), u(outro), a(PERGUNTA_NOME_AGENTE), u("Ana"),
    a("Em qual estado você atua e qual é o seu ramo de atividade?")], { nome: { valor: "Ana", evidencia: "Ana" } });
  expect(dados.estabelecimento).toBeUndefined();
  expect(ultima).toMatchObject({ encaminhar: false, estado: "agente" });
});
it("Meta: o catálogo que o banco sabe que saiu não é enviado de novo", () => {
  const historico = [u("Oi, quero o catálogo"), a(ABERTURA_AGENTE), u(mercado), a("[anexo indisponivel]"), u("Ana")];
  const responder = (jaEnviado: boolean) => respostaMetaAgente(config, historico, {}, RESUMO_META_AGENTE, true, null, jaEnviado);
  expect(responder(false)?.materialSolicitado).toBe("catalogo");
  expect(responder(true)?.materialSolicitado).toBeUndefined();
});
