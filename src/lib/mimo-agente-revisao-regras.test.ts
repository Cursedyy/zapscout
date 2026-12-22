import { expect, it } from "vitest";
import {
  configInicialAgente, cortesiaAgente, ofertaDeTerceirosOrientadaAgente, promptAgente, RESPOSTA_FORNECEDOR_AGENTE, revendaOuNegocioAgente,
  semNegocioHojeAgente, type MensagemAgente,
} from "./mimo-agente";
import { formularioAgente, FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import { canonizarHistoricoAgente } from "./mimo-agente-historico";
import { ABERTURA_AGENTE } from "./mimo-agente-opcoes";
import { respostaAprovadaAgente, RESPOSTA_SEM_CNPJ_AGENTE } from "./mimo-agente-respostas-aprovadas";

// Revisão de 21 e 22/12/2026: frases reais lidas pelas regras do servidor.
const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });

it.each([
  "Tenho uma loja e quero trabalhar com a MiMo", "Sou distribuidor e quero trabalhar com vocês",
  "Queremos trabalhar com a MiMo, somos uma rede de mercados", "Tenho uma academia e quero começar a vender os produtos de vocês",
  "Não tenho loja física, faço marmitas por encomenda", "Não tenho loja, trabalho com vendas online",
  "Bom dia! Somos uma rede de lojas e queremos trabalhar com vocês", "Loja virtual, não tenho loja física",
  "Faço marmita fit em casa, não tenho empresa aberta", "Não tenho loja, sou revendedora autônoma",
  "Tenho uma papelaria e quero trabalhar com vocês", "Tenho uma loja de roupas e gostaria de trabalhar com vocês",
  "Tenho academia, quero começar a vender produtos saudáveis", "Tenho clínica de nutrição e quero começar a revender",
  "Sou MEI, não tenho loja", "Estou desempregada mas vendo bolos", "Estou desempregada, mas faço doces pra vender",
  "Eu sou distribuidor, tenho empresa sim", "Temos 12 lojas em SP e queremos trabalhar com vocês",
  "Não tenho empresa, estou vendendo na feira", "Quero começar a revender na minha loja",
  "[Transcrição de áudio] Tenho uma cafeteria e queria trabalhar com vocês",
  "Quero revender, não tenho loja, trabalho em feirinhas de artesanato", "Não tenho empresa, sou feirante",
  "Queria ser revendedora, porém n tenho loja física", "ñ tenho loja, faço bolos pra vender",
  "Tenho um açougue e quero começar a vender produtos saudáveis",
])("quem tem negócio ou já vende não sai como sem negócio: %s", (texto) => {
  expect(semNegocioHojeAgente(texto)).toBe(false);
});
it.each([
  "Não tenho empresa", "Quero começar a revender", "Procuro trabalho", "Não tenho empório, quero começar a revender",
  "Quero começar um negócio", "Quero começar meu negócio", "Estou desempregada", "estou desempregada, não vendo no momento",
  "estou desempregada, estou vendo algo pra fazer", "estou desempregada e não revendo nada", "sem trabalho, to vendo uma renda extra",
  "Não tenho empresa, quero começar a revender em casa", "Quero começar a vender em casa", "Estou começando agora, não tenho loja",
  "Ainda não vendo nada", "Procuro trabalho com vendas online", "Quero começar um negócio de vendas online",
  "Como faço pra começar a vender?", "Sou dona de casa e não tenho empresa", "Tenho vontade de abrir um negócio",
  "Tenho uma amiga que tem loja, eu quero começar a vender", "Tenho experiência em loja, busco trabalho",
  "Eu n tenho comércio", "ñ tenho empresa", "Não tenho loja, trabalho com divulgação no Instagram",
])("quem não vende nada hoje continua fora do perfil: %s", (texto) => {
  expect(semNegocioHojeAgente(texto)).toBe(true);
});

it.each([
  ["Quero comprar para minha loja, tem representante aqui?", null], ["Tenho um mercado, quero o contato do representante", null],
  ["Gostaria de um representante para me atender", null], ["Quero revender, vocês têm representante aqui?", null],
  ["Quero ser representante", FORMULARIO_REPRESENTANTE_AGENTE], ["Sou representante comercial", FORMULARIO_REPRESENTANTE_AGENTE],
  ["Quero ser representante, já tem representante na minha cidade?", FORMULARIO_REPRESENTANTE_AGENTE],
  ["Eu faço representações de produtos importados", FORMULARIO_REPRESENTANTE_AGENTE],
  ["Revender não, trabalho com representação somente", FORMULARIO_REPRESENTANTE_AGENTE],
])("quem procura um representante não é candidato: %s", (texto, formulario) => {
  expect(formularioAgente(texto)).toBe(formulario);
});
it.each([
  ["Tenho uma farmácia e quero ser representante", true], ["Quero revender e ser representante", true],
  ["Trabalho com vendas e quero ser representante", false], ["Sou representante comercial", false],
  ["Tenho uma empresa de representação e quero ser representante", false], ["Tenho interesse em ser representante, não tenho loja", false],
])("o negócio dito na mesma mensagem conta contra o formulário: %s", (texto, esperado) => {
  expect(revendaOuNegocioAgente([u("Oi"), a(ABERTURA_AGENTE), u(texto)], {})).toBe(esperado);
});

it("a resposta sobre o CNPJ e o prompt não convidam quem ainda não vende", () => {
  expect(respostaAprovadaAgente("Precisa ter CNPJ para revender?")).toBe(RESPOSTA_SEM_CNPJ_AGENTE);
  expect(RESPOSTA_SEM_CNPJ_AGENTE + promptAgente(configInicialAgente, {})).not.toMatch(/está começando/);
  // A resposta antiga que já saiu na conversa é lida como a atual.
  expect(canonizarHistoricoAgente([a("Pode sim! Aceitamos revendedores sem CNPJ, inclusive quem está começando.")])).toEqual([a(RESPOSTA_SEM_CNPJ_AGENTE)]);
});
it("o fornecedor já orientado segue sem lembrete até falar da MiMo", () => {
  const conversa = [u("Sou fornecedor"), a(RESPOSTA_FORNECEDOR_AGENTE)];
  for (const texto of ["Ok, obrigado", "Vendemos embalagens"]) expect(ofertaDeTerceirosOrientadaAgente([...conversa, u(texto)])).toBe(true);
  for (const texto of ["Quero revender", "Tenho um mercado e quero revender"]) expect(ofertaDeTerceirosOrientadaAgente([...conversa, u(texto)])).toBe(false);
});
it("cortesia é só agradecimento, confirmação ou emoji", () => {
  for (const texto of ["Ok", "Obrigada!", "ok, muito obrigado", "👍👍", "Boa noite", "Valeu 😊", "[Transcrição de áudio] Obrigada"]) expect(cortesiaAgente(texto), texto).toBe(true);
  for (const texto of ["Ok, quanto custa?", "Não consegui", "Obrigada, mas o site não abre", "Quero revender", "sim, tenho loja"]) expect(cortesiaAgente(texto), texto).toBe(false);
});
