import { beforeEach, expect, it, vi } from "vitest";
const fichaRevenda = vi.hoisted(() => vi.fn());
vi.mock('./mimo-agente-revenda.server',()=>({lerFichaRevendaAgente:fichaRevenda}));
it('entrega encaminhamento sem sinal quente com contexto do cliente',async()=>{
 const anterior=f.rpc.getMockImplementation()!;
 f.rpc.mockImplementation(async(nome,p)=>p._acao==='reservar_alerta'?{error:null,data:{...fila,tipo:'lead',nome:'Contato sintético',telefone:'5511999999999',sinal:{quente:false,motivos:['encaminhamento_equipe'],evidencias:[{evento:'sintetico',trecho:'Preciso saber os ingredientes.'}]},dados_encaminhamento:completos}}:anterior(nome,p));
 expect(await executarObservacaoMimo()).toBe('aceita');
 expect(f.grupoEnviar).toHaveBeenCalledWith('token-privado',expect.anything(),expect.stringContaining('Preciso saber os ingredientes'));
 expect(f.individual).not.toHaveBeenCalled();
});
const f=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),remetente:vi.fn(),listar:vi.fn(),confirmar:vi.fn(),grupoEnviar:vi.fn(),individual:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{rpc:f.rpc,from:f.from}}));
vi.mock('./mimo-agente-worker.server',()=>({obterRemetenteAgente:f.remetente}));
vi.mock('./uazapi.server',()=>({uazSendText:f.individual,uazLocalizarGrupoQuentes:f.listar,uazConfirmarGrupoQuentes:f.confirmar,uazEnviarGrupoQuentes:f.grupoEnviar}));
import {executarObservacaoMimo} from './mimo-agente-quentes-worker.server';
import { PERGUNTA_MINIMO_REDUZIDO_AGENTE, PERGUNTA_MINIMO_REVENDA_AGENTE } from './mimo-agente-opcoes';
const jid='120363000000000001@g.us';
const pedido={empresa:'empresa',vinculo:'vinculo',versao:2,status:'pendente'};
const fila={id:'alerta',reserva:'reserva',empresa_id:'empresa',vinculo_id:'vinculo',config_versao:3,destino:jid,tipo:'teste'};
const completos={nome:{valor:'Ana',evidencia:'Ana'},cidade_uf:{valor:'SP',evidencia:'SP'},estabelecimento:{valor:'Padaria',evidencia:'Padaria'}};
/** Supabase table fake: every read answers `linha`; updates are recorded in `f.from`'s calls. */
function tabela(linha:unknown=null){const q:Record<string,unknown>={};for(const m of ['select','eq','order','limit','update'])q[m]=(...a:unknown[])=>{atualizacoes.push([m,a]);return q;};q.maybeSingle=async()=>({data:linha,error:null});q.then=(ok:(v:unknown)=>unknown)=>ok({data:null,error:null});return q;}
let atualizacoes:[string,unknown[]][]=[];
beforeEach(()=>{
 vi.resetAllMocks();atualizacoes=[];f.from.mockImplementation(()=>tabela());f.remetente.mockResolvedValue('token-privado');f.listar.mockResolvedValue(jid);f.confirmar.mockResolvedValue({jid,nome:'Leads Quentes 🔥'});f.grupoEnviar.mockResolvedValue({id:'aceite'});
 f.rpc.mockImplementation(async(nome:string,p:{_acao:string})=>({error:null,data:nome==='mimo_quentes_grupo'?(p._acao==='consultar'?pedido:true):p._acao==='reservar_alerta'?fila:p._acao==='reservar_analise'?null:true}));
});
it("a recusa do mínimo não gera sinal de revenda para a equipe", async () => {
  const anterior = f.rpc.getMockImplementation()!;
  let analisou = false;
  f.rpc.mockImplementation(async (nome, p) => {
    if (p._acao === "reservar_analise" && !analisou) {
      analisou = true;
      return { error: null, data: { empresa_id: "empresa", lead_id: "lead", reserva: "reserva", sequencia: 1,
        mensagens: [
          { id: "1", direcao: "recebida", texto: "Quero revender, tenho um mercado em SP" },
          { id: "2", direcao: "enviada", texto: PERGUNTA_MINIMO_REVENDA_AGENTE },
          { id: "3", direcao: "recebida", texto: "Não" },
          { id: "4", direcao: "enviada", texto: PERGUNTA_MINIMO_REDUZIDO_AGENTE },
          { id: "5", direcao: "recebida", texto: "Não" },
        ] } };
    }
    return anterior(nome, p);
  });
  await executarObservacaoMimo();
  expect(f.rpc).toHaveBeenCalledWith("mimo_quentes_operar", { _acao: "registrar_sinal", _p: {
    empresa_id: "empresa", lead_id: "lead", reserva: "reserva", sequencia: 1, quente: false, motivos: [], evidencias: [],
  } });
});
it("usa o contexto devolvido pela reserva e inclui a ficha do lead", async () => {
  const anterior = f.rpc.getMockImplementation()!;
  const lead = "10000000-0000-4000-8000-000000000001";
  f.rpc.mockImplementation(async (nome, p) => p._acao === "reservar_alerta"
    ? { error: null, data: { ...fila, tipo: "lead", nome: "Cadastro", telefone: "5511999999999",
        lead_id: lead,
        sinal: { quente: false, motivos: ["encaminhamento_equipe"], evidencias: [] },
        dados_encaminhamento: {
          minimo_revenda: { valor: "Aceitou o pedido mínimo de R$ 1.500,00", evidencia: "Sim" },
          nome: { valor: "Pessoa sintética", evidencia: "Meu nome é Pessoa sintética" },
          cidade_uf: completos.cidade_uf, estabelecimento: completos.estabelecimento,
          necessidade: { valor: "valor inicial", evidencia: "Qual é o valor inicial?" },
        } } }
    : anterior(nome, p));
  expect(await executarObservacaoMimo()).toBe("aceita");
  const texto = f.grupoEnviar.mock.calls[0][2];
  expect(texto).toContain("*👤 Quem é*\nPessoa sintética");
  expect(texto).not.toContain("aceitou na conversa");
  expect(texto).toContain("Pergunta do cliente: “Qual é o valor inicial?”");
  expect(texto).toContain("https://zapscout.com.br/mimo/leads?lead=" + lead);
  expect(f.grupoEnviar).toHaveBeenCalledTimes(1);
});

it("contexto complementar inválido preserva o envio autorizado com a dúvida registrada", async () => {
  const anterior = f.rpc.getMockImplementation()!;
  f.rpc.mockImplementation(async (nome, p) => p._acao === "reservar_alerta"
    ? { error: null, data: { ...fila, tipo: "lead", nome: "Cadastro", telefone: "5511999999999",
        dados_encaminhamento: { nome: ["inválido"] }, sinal: { quente: false, motivos: ["encaminhamento_equipe"],
          evidencias: [{ evento: "origem", trecho: "Qual o pedido mínimo?" }] } } }
    : anterior(nome, p));
  fichaRevenda.mockResolvedValue({ id: "ficha", preenchidoEm: new Date().toISOString(), minimoCentavos: 100000,
    respostas: { nome: "Pessoa Teste", cidade: "Cidade Teste", uf: "RS", canal: "emporio", prazo: "agora" } });
  expect(await executarObservacaoMimo()).toBe("aceita");
  expect(f.grupoEnviar).toHaveBeenCalledExactlyOnceWith(
    "token-privado", expect.anything(), expect.stringContaining("Pergunta do cliente: “Qual o pedido mínimo?”"),
  );
});

it('acrescenta todos os dados da ficha ao aviso durável sem nova classificação',async()=>{
 const anterior=f.rpc.getMockImplementation()!;
 f.rpc.mockImplementation(async(nome,p)=>p._acao==='reservar_alerta'?{error:null,data:{...fila,tipo:'lead',nome:'Teste',telefone:'5511999999999',sinal:{quente:false,motivos:['encaminhamento_equipe'],evidencias:[]}}}:anterior(nome,p));
 fichaRevenda.mockResolvedValue({id:'ficha',preenchidoEm:new Date().toISOString(),minimoCentavos:100000,respostas:{nome:'Pessoa Teste',cidade:'Cidade Teste',uf:'RS',canal:'emporio',prazo:'pesquisando'}});
 expect(await executarObservacaoMimo()).toBe('aceita');
 const texto=f.grupoEnviar.mock.calls[0][2];
 for(const trecho of ['Pessoa Teste','Cidade Teste/RS','Empório','R$ 1.000,00','Ainda estou pesquisando','Não comprova compra']) expect(texto).toContain(trecho);
 expect(fichaRevenda).toHaveBeenCalledWith('empresa','5511999999999');
 expect(f.grupoEnviar).toHaveBeenCalledTimes(1);
});
it('descobre, confirma, testa o grupo e só ativa após o aceite persistido',async()=>{
 expect(await executarObservacaoMimo()).toBe('aceita');
 expect(f.grupoEnviar).toHaveBeenCalledExactlyOnceWith('token-privado',{jid,nome:'Leads Quentes 🔥'},expect.stringContaining('Nenhum lead antigo'));
 expect(f.individual).not.toHaveBeenCalled();
 const acoes=f.rpc.mock.calls.map(([nome,p])=>`${nome}:${p._acao}`);
 expect(acoes.indexOf('mimo_quentes_grupo:confirmar')).toBeLessThan(acoes.indexOf('mimo_quentes_operar:autorizar_alerta'));
 expect(acoes.indexOf('mimo_quentes_operar:finalizar_alerta')).toBeLessThan(acoes.indexOf('mimo_quentes_grupo:ativar'));
 expect(f.confirmar).toHaveBeenCalledTimes(2);
});
it('não escolhe nem envia quando o grupo não é encontrado',async()=>{
 f.listar.mockRejectedValue(Error('grupo_quentes_nao_encontrado'));
 expect(await executarObservacaoMimo()).toBe('grupo_pendente');
 expect(f.rpc).toHaveBeenCalledWith('mimo_quentes_grupo',{_acao:'diagnostico',_p:{empresa:'empresa',versao:2,erro:'grupo_quentes_nao_encontrado'}});
 expect(f.grupoEnviar).not.toHaveBeenCalled();expect(f.individual).not.toHaveBeenCalled();
});
it('autorização cancelada não envia ao grupo nem ativa os avisos',async()=>{
 const anterior=f.rpc.getMockImplementation()!;
 f.rpc.mockImplementation(async(nome,p)=>p._acao==='autorizar_alerta'?{error:null,data:false}:anterior(nome,p));
 expect(await executarObservacaoMimo()).toBe('cancelada');expect(f.grupoEnviar).not.toHaveBeenCalled();
 expect(f.rpc.mock.calls.some(([,p])=>p._acao==='ativar')).toBe(false);
});
it('aceite perdido permanece incerto sem ativar ou repetir',async()=>{
 f.grupoEnviar.mockRejectedValue(Error('timeout'));
 expect(await executarObservacaoMimo()).toBe('incerta');
 expect(f.grupoEnviar).toHaveBeenCalledTimes(1);
 expect(f.rpc).toHaveBeenCalledWith('mimo_quentes_operar',{_acao:'finalizar_alerta',_p:{id:'alerta',reserva:'reserva',message_id:null}});
 expect(f.rpc.mock.calls.some(([,p])=>p._acao==='ativar')).toBe(false);
});
// #81: read-only fake of the tables the worker consults (conversation, agent config, agent queue).
type CenarioAgente = {
  conversa: {
    id: string;
    estado: string;
    dados: unknown;
    vinculo_id: string;
  } | null;
  config?: { modo: string; vinculo_id: string | null } | null;
  fila?: { estado: string; updated_at: string } | null;
};
const agora = () => new Date().toISOString();
const atendendo: CenarioAgente = {
  conversa: {
    id: "conversa",
    estado: "agente",
    dados: {},
    vinculo_id: "vinculo",
  },
  config: { modo: "ativo", vinculo_id: "vinculo" },
  fila: { estado: "enviada", updated_at: agora() },
};
function tabelasAgente({
  conversa,
  config = null,
  fila = null,
}: CenarioAgente) {
  const consulta = (resultado: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "gte", "limit", "update"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: resultado, error: null });
    return q;
  };
  f.from.mockImplementation((tabela: string) =>
    consulta(
      tabela === "mimo_agente_conversas"
        ? conversa
        : tabela === "mimo_agente_config"
          ? config
          : fila,
    ),
  );
}
/** One analysis of "Quero fazer um pedido" (hot by the text detector); `adiar` answers adiar_analise. */
function analisarMensagensQuentes(
  adiar: { error: unknown; data: unknown } = { error: null, data: true },
) {
  const anterior = f.rpc.getMockImplementation()!;
  let analisou = false;
  f.rpc.mockImplementation(async (nome, p) => {
    if (p._acao === "reservar_analise" && !analisou) {
      analisou = true;
      return {
        error: null,
        data: {
          empresa_id: "empresa",
          lead_id: "lead",
          reserva: "reserva",
          sequencia: 1,
          mensagens: [
            { id: "1", direcao: "recebida", texto: "Quero fazer um pedido" },
          ],
        },
      };
    }
    if (p._acao === "adiar_analise") return adiar;
    return anterior(nome, p);
  });
}
const chamada = (acao: string) =>
  f.rpc.mock.calls.find(([, p]) => p._acao === acao)?.[1]._p;

it("#81: com o agente atendendo, a análise é adiada (não concluída como fria) e nada vai ao grupo", async () => {
  tabelasAgente(atendendo);
  analisarMensagensQuentes();
  await executarObservacaoMimo();
  expect(chamada("adiar_analise")).toEqual({
    empresa_id: "empresa",
    lead_id: "lead",
    reserva: "reserva",
    sequencia: 1,
  });
  expect(chamada("registrar_sinal")).toBeUndefined();
});

it.each<[string, CenarioAgente]>([
  [
    "modo piloto ligado depois (revisão P2-1)",
    { ...atendendo, config: { modo: "piloto", vinculo_id: "vinculo" } },
  ],
  [
    "agente desativado",
    { ...atendendo, config: { modo: "desativado", vinculo_id: "vinculo" } },
  ],
  [
    "outro número comercial",
    { ...atendendo, config: { modo: "ativo", vinculo_id: "outro" } },
  ],
  [
    "fila recente cancelada (revisão P2-1)",
    { ...atendendo, fila: { estado: "cancelada", updated_at: agora() } },
  ],
  [
    "fila incerta",
    { ...atendendo, fila: { estado: "incerta", updated_at: agora() } },
  ],
  [
    "fila de mais de um dia",
    {
      ...atendendo,
      fila: {
        estado: "enviada",
        updated_at: new Date(Date.now() - 25 * 3600e3).toISOString(),
      },
    },
  ],
  ["sem fila", { ...atendendo, fila: null }],
  [
    "conversa encaminhada",
    {
      ...atendendo,
      conversa: { id: "c", estado: "humano", dados: {}, vinculo_id: "vinculo" },
    },
  ],
  ["sem conversa do agente", { conversa: null }],
])(
  "#81: sem capacidade de atendimento (%s), o sinal quente segue na hora",
  async (_, cenario) => {
    tabelasAgente(cenario);
    analisarMensagensQuentes();
    await executarObservacaoMimo();
    expect(chamada("adiar_analise")).toBeUndefined();
    expect(chamada("registrar_sinal")).toMatchObject({ quente: true });
  },
);

it.each([
  [
    "SQL do adiamento ainda não aplicado",
    { error: { code: "P0001" }, data: null },
  ],
  [
    "adiamento recusado (mensagem com mais de 24 h)",
    { error: null, data: false },
  ],
])(
  "#81: %s: o detector roda como antes, sem descartar o sinal",
  async (_, adiar) => {
    tabelasAgente(atendendo);
    analisarMensagensQuentes(adiar);
    await executarObservacaoMimo();
    expect(chamada("registrar_sinal")).toMatchObject({ quente: true });
  },
);

it("#81: aviso quente usa os dados que o agente já confirmou", async () => {
  tabelasAgente({
    conversa: {
      id: "conversa",
      estado: "humano",
      vinculo_id: "vinculo",
      dados: {
        nome: { valor: "Pessoa sintética", evidencia: "Pessoa sintética" },
        cidade_uf: { valor: "MG", evidencia: "MG" },
      },
    },
  });
  const anterior = f.rpc.getMockImplementation()!;
  f.rpc.mockImplementation(async (nome, p) =>
    p._acao === "reservar_alerta"
      ? {
          error: null,
          data: {
            ...fila,
            tipo: "lead",
            nome: "Perfil",
            telefone: "5511999999999",
            lead_id: "10000000-0000-4000-8000-000000000001",
            sinal: {
              quente: true,
              motivos: ["intencao_de_pedido"],
              evidencias: [],
            },
          },
        }
      : anterior(nome, p),
  );
  // Owner 21/12/2026: without the branch the lead never reaches the sales group; the notice is cancelled.
  expect(await executarObservacaoMimo()).toBe("sem_nome_estado_ramo");
  expect(f.grupoEnviar).not.toHaveBeenCalled();
  expect(f.from).toHaveBeenCalledWith("mimo_agente_alertas");
});

it.each(["sem permissão nas tabelas do agente", "conversa do agente sem dados"])(
  "caso 07/12/2026 (%s): o aviso usa o que o lead respondeu nas mensagens",
  async (cenario) => {
    // Newest first, as the query orders them.
    const eventos = [
      ["recebida", "Distribuidora de alimentos"],
      ["enviada", "Qual é o ramo de atuação da sua distribuidora?"],
      ["recebida", "Uberaba MG"],
      ["enviada", "Em qual estado você pretende distribuir?"],
      ["recebida", "Distribuidor(a)"],
      ["enviada", "O que melhor descreve você?"],
      ["recebida", "Hércules"],
      ["enviada", "Como você se chama?"],
      ["recebida", "Olá! Quero ser distribuidor MiMo no Sudeste."],
    ].map(([direcao, texto]) => ({ direcao, texto }));
    f.from.mockImplementation((tabela: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.maybeSingle = async () => cenario.startsWith("sem")
        ? { data: null, error: { code: "42501" } }
        : { data: { id: "conversa", estado: "humano", vinculo_id: "vinculo", dados: {} }, error: null };
      q.limit = () => tabela === "mimo_whatsapp_eventos" ? Promise.resolve({ data: eventos, error: null }) : q;
      return q;
    });
    const anterior = f.rpc.getMockImplementation()!;
    f.rpc.mockImplementation(async (nome, p) => p._acao === "reservar_alerta"
      ? { error: null, data: { ...fila, tipo: "lead", nome: "Mercado sintético", telefone: "5511999999999",
          lead_id: "10000000-0000-4000-8000-000000000001",
          sinal: { quente: true, motivos: ["revenda_confirmada", "estado_informado", "perfil_comercial_informado"],
            evidencias: [{ evento: "1", trecho: "Olá! Quero ser distribuidor MiMo no Sudeste." }, { evento: "2", trecho: "Uberaba MG" }, { evento: "3", trecho: "Distribuidor(a)" }] } } }
      : anterior(nome, p));
    expect(await executarObservacaoMimo()).toBe("aceita");
    const texto = f.grupoEnviar.mock.calls[0][2];
    expect(texto).toContain("*👤 Quem é*\nHércules · Uberaba MG\nDistribuidora de alimentos\n");
    expect(texto).toContain("Quer distribuir produtos da MiMo.");
    expect(texto).not.toContain("revend");
  },
);

it("21/12/2026: sem nome, estado e ramo o encaminhamento não vai ao grupo e o aviso é cancelado", async () => {
  const anterior = f.rpc.getMockImplementation()!;
  f.rpc.mockImplementation(async (nome, p) => p._acao === "reservar_alerta"
    ? { error: null, data: { ...fila, tipo: "lead", nome: "Regina", telefone: "5511999999999",
        sinal: { quente: false, motivos: ["encaminhamento_equipe"], evidencias: [] },
        dados_encaminhamento: { nome: { valor: "Regina", evidencia: "Regina" }, cidade_uf: { valor: "São Paulo", evidencia: "São Paulo" },
          estabelecimento: { valor: "estou desenpregada", evidencia: "São Paulo e estou desenpregada" } } } }
    : anterior(nome, p));
  expect(await executarObservacaoMimo()).toBe("sem_nome_estado_ramo");
  expect(f.grupoEnviar).not.toHaveBeenCalled();
  expect(atualizacoes).toContainEqual(["update", [{ estado: "cancelada", erro: "sem_nome_estado_ramo" }]]);
  expect(f.rpc.mock.calls.some(([, p]) => p._acao === "autorizar_alerta")).toBe(false);
});
it("21/12/2026: encaminhamento de suporte vai ao grupo mesmo sem ramo", async () => {
  f.from.mockImplementation((t: string) => tabela(t === "mimo_agente_fila" ? { resultado: { estado: "humano", motivo: "suporte" } } : null));
  const anterior = f.rpc.getMockImplementation()!;
  f.rpc.mockImplementation(async (nome, p) => p._acao === "reservar_alerta"
    ? { error: null, data: { ...fila, tipo: "lead", nome: "Cliente", telefone: "5511999999999", encaminhamento_fila_id: "fila-1",
        sinal: { quente: false, motivos: ["encaminhamento_equipe"], evidencias: [{ evento: "1", trecho: "Meu pedido chegou quebrado" }] } } }
    : anterior(nome, p));
  expect(await executarObservacaoMimo()).toBe("aceita");
  expect(f.grupoEnviar).toHaveBeenCalledTimes(1);
});
