import { PoliticaComercialAgente } from "./mimo-agente-politica";
import { ConfigAudioAgente } from "./mimo-agente-audio-config";
import { MimoCarregando } from "./mimo-carregando";
import { MateriaisAgente } from "./mimo-agente-operacao";
import { AuditoriaAgente } from "./mimo-agente-auditoria";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, PauseCircle, Send, FlaskConical } from "lucide-react";
import { ConversasAgente, type Painel } from "./mimo-agente-conversas";
import { MimoAviso, MimoCabecalho, MimoSelo, mimoCampo, mimoCartao, type MimoTom } from "./mimo-ui";
import { cn } from "@/lib/utils";
const caixa = cn(mimoCartao, "space-y-4");
const MODOS: Record<string, MimoTom> = { ativo: "ativo", piloto: "atencao" };
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  configAgenteSchema,
  configInicialAgente,
  camposAgente,
  rotulosCamposAgente as rotulos,
  type ConfigAgente,
  type DadosAgente,
  type MensagemAgente,
} from "@/lib/mimo-agente";
import {
  acaoAgenteSchema,
  alterarAgenteMimo,
  painelAgenteMimo,
  simularAgenteMimo,
} from "@/lib/mimo-agente.functions";
type DiagnosticoSimulacao = Awaited<ReturnType<typeof simularAgenteMimo>>["diagnostico"];
type MensagemSimulada = MensagemAgente & { nota?: string };

/** One line under each simulated reply saying which model answered and why Claude was skipped. */
export function textoProvedorSimulacao(d: DiagnosticoSimulacao | undefined): string {
  if (!d?.provedor) return "Resposta pronta do agente (sem chamar a IA)";
  if (d.provedor === "claude") return "Respondido por Claude Haiku 5.5";
  if (!d.chaveAnthropic) return "Respondido por Gemini · sem ANTHROPIC_API_KEY";
  const f = d.falhaClaude;
  if (!f) return "Respondido por Gemini";
  return (
    "Respondido por Gemini · Claude falhou: " +
    f.rotulo +
    (f.status ? " (" + f.status + ")" : "") +
    (f.detalhe ? " · " + f.detalhe : "")
  );
}

export function MimoAgentePage() {
  const q = useQuery({
    queryKey: ["mimo-agente"],
    queryFn: () => painelAgenteMimo(),
    refetchInterval: 10000,
  });
  if (q.isPending) return <MimoCarregando />;
  if (q.error)
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-8">
        <MimoCabecalho faixa="Atendimento" titulo="Agente de atendimento" icon={Bot} />
        <MimoAviso tom="erro" role="alert">
          {q.error.message}
        </MimoAviso>
        <Button onClick={() => q.refetch()}>Tentar novamente</Button>
      </div>
    );
  return (
    <EditorAgente
      painel={q.data!.painel as unknown as Painel}
      vinculos={q.data!.vinculos}
      chaveAnthropic={(q.data as { chaveAnthropic?: boolean }).chaveAnthropic}
    />
  );
}
function EditorAgente({
  painel: p,
  vinculos,
  chaveAnthropic,
}: {
  painel: Painel;
  vinculos: { id: string; numero_comercial: string; ativo: boolean }[];
  chaveAnthropic?: boolean;
}) {
  const qc = useQueryClient();
  const [rascunho, setRascunho] = useState<ConfigAgente | null>(null),
    [vinculo, setVinculo] = useState("");
  const [rascunhoRevisao, setRascunhoRevisao] = useState<number | null>(null);
  const [erroSim, setErroSim] = useState("");
  const [grupoB, setGrupoB] = useState(false);
  const [sim, setSim] = useState<MensagemSimulada[]>([]),
    [dados, setDados] = useState<DadosAgente>({}),
    [entrada, setEntrada] = useState("");
  const [resumo, setResumo] = useState("");
  const cfg = rascunho ?? configAgenteSchema.parse(p.config?.rascunho ?? configInicialAgente);
  const editar = <K extends keyof ConfigAgente>(k: K, v: ConfigAgente[K]) => {
    if (!rascunho) setRascunhoRevisao(p.config?.revisao ?? 1);
    setRascunho({ ...cfg, [k]: v });
  };
  const atualizar = () => qc.invalidateQueries({ queryKey: ["mimo-agente"] });
  const salvar = useMutation({
    mutationFn: (data: { data: z.infer<typeof acaoAgenteSchema> }) => alterarAgenteMimo(data),
    onSuccess: (_r, variables) => {
      if (variables.data?.acao === "salvar") {
        setRascunho(null);
        setRascunhoRevisao(null);
      }
      atualizar();
      toast.success("Alteração registrada.");
    },
    onError: (e) => toast.error(e.message),
  });
  const agir = (
    acao:
      | "salvar"
      | "publicar"
      | "pausar_geral"
      | "ativar"
      | "assumir"
      | "pausar"
      | "devolver"
      | "revisar",
    extra: Record<string, unknown> = {},
  ) =>
    salvar.mutate({
      data: {
        acao,
        revisao: acao === "salvar" ? (rascunhoRevisao ?? p.config?.revisao) : p.config?.revisao,
        publicada: p.config?.publicada ?? undefined,
        ...extra,
      } as z.infer<typeof acaoAgenteSchema>,
    });
  const simulador = useMutation({
    mutationFn: simularAgenteMimo,
    onMutate: () => setErroSim(""),
    onSuccess: (r) => {
      setSim((s) => [
        ...s,
        { role: "assistant", content: r.resposta, nota: textoProvedorSimulacao(r.diagnostico) },
      ]);
      setDados(r.dados);
      setResumo(r.resumo + " · " + r.estado + " · " + r.motivo);
      atualizar();
    },
    onError: (e) => {
      // Keep the failure on screen and give the unanswered message back so "Simular" retries it.
      const enviada = sim[sim.length - 1];
      if (enviada?.role === "user") {
        setSim(sim.slice(0, -1));
        setEntrada((atual) => atual || enviada.content);
      }
      setErroSim(e.message || "A simulação falhou sem mensagem de erro.");
      toast.error(e.message || "A simulação falhou.");
    },
  });
  useEffect(() => {
    setErroSim("");
    setSim([]);
    setDados({});
    setResumo("");
  }, [p.config?.revisao]);
  const enviarSim = () => {
    if (!entrada.trim() || !p.config) return;
    const mensagens = [...sim, { role: "user" as const, content: entrada.trim() }];
    setSim(mensagens);
    setEntrada("");
    simulador.mutate({
      data: {
        revisao: p.config.revisao,
        mensagens: mensagens.map(({ role, content }) => ({ role, content })),
        dados,
        ...(grupoB ? { grupoPiloto: "B" as const } : {}),
      },
    });
  };
  const texto = (
    k:
      | "nome"
      | "apresentacao"
      | "tom"
      | "vocabulario"
      | "exemplos"
      | "conhecimento"
      | "restricoes"
      | "disponibilidade",
    label: string,
    grande = false,
  ) => (
    <label className="grid gap-2 text-sm">
      {label}
      {grande ? (
        <Textarea
          value={cfg[k]}
          onChange={(e) => editar(k, e.target.value)}
          rows={k === "conhecimento" ? 10 : 4}
        />
      ) : (
        <Input value={cfg[k]} onChange={(e) => editar(k, e.target.value)} />
      )}
    </label>
  );
  const numero = (
    k:
      | "tamanho"
      | "silencioSegundos"
      | "agrupamentoSegundos"
      | "digitandoMinMs"
      | "digitandoMaxMs"
      | "maxMensagens"
      | "limiteDiario",
    label: string,
  ) => (
    <label className="grid gap-2 text-sm">
      {label}
      <Input type="number" value={cfg[k]} onChange={(e) => editar(k, Number(e.target.value))} />
    </label>
  );
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <MimoCabecalho
        faixa="Atendimento"
        titulo="Agente de atendimento"
        icon={Bot}
        descricao="Revenda, consumo e suporte · revisão humana · atendimento automático 24h"
      >
        <MimoSelo tom={MODOS[p.config?.modo ?? ""] ?? "neutro"} className="text-sm">
          {p.config?.modo ?? "Operação"} · versão {p.config?.publicada ?? "não publicada"}
        </MimoSelo>
      </MimoCabecalho>
      {p.gestor && (
        <div className={cn(mimoCartao, "flex flex-wrap items-center gap-2 py-4")}>
          <p className="mr-auto max-w-md text-sm text-muted-foreground">
            {rascunho ? (
              <strong className="text-[var(--warning)]">Há alterações não salvas. </strong>
            ) : null}
            Salve o rascunho, teste no simulador e só então publique.
          </p>
          <Button
            disabled={salvar.isPending}
            onClick={() => {
              const r = configAgenteSchema.safeParse(cfg);
              if (!r.success) {
                toast.error(r.error.issues[0].message);
                return;
              }
              agir("salvar", { config: r.data });
              setSim([]);
              setDados({});
            }}
          >
            Salvar rascunho
          </Button>
          <Button
            variant="outline"
            disabled={!!rascunho || salvar.isPending || p.config?.testada !== p.config?.revisao}
            onClick={() => agir("publicar")}
          >
            Publicar versão
          </Button>
          <Button
            variant="destructive"
            disabled={salvar.isPending}
            onClick={() => agir("pausar_geral")}
          >
            <PauseCircle />
            Pausa geral
          </Button>
        </div>
      )}
      <Tabs defaultValue="operacao">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 rounded-2xl p-1.5">
          <TabsTrigger value="operacao">Conversas</TabsTrigger>
          {p.gestor && (
            <>
              <TabsTrigger value="personalidade">Personalidade</TabsTrigger>
              <TabsTrigger value="conhecimento">Conhecimento</TabsTrigger>
              <TabsTrigger value="comportamento">Comportamento</TabsTrigger>
            </>
          )}
          {p.gestor && (
            <TabsTrigger value="simulador">
              <FlaskConical className="mr-1 h-4 w-4" />
              Simulador e publicação
            </TabsTrigger>
          )}
        </TabsList>
        {p.gestor && (
          <>
            <TabsContent value="personalidade">
              <section className={caixa}>
                {texto("nome", "Nome do assistente")}
                {texto("apresentacao", "Apresentação transparente", true)}
                {texto("tom", "Tom de voz")}
                <label className="grid gap-2 text-sm">
                  Formalidade
                  <select
                    className={mimoCampo}
                    value={cfg.formalidade}
                    onChange={(e) =>
                      editar("formalidade", e.target.value as ConfigAgente["formalidade"])
                    }
                  >
                    <option value="informal">Informal</option>
                    <option value="equilibrada">Equilibrada</option>
                    <option value="formal">Formal</option>
                  </select>
                </label>
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={cfg.emojis}
                    onChange={(e) => editar("emojis", e.target.checked)}
                  />
                  Permitir emojis
                </label>
                {numero("tamanho", "Limite de caracteres por resposta (80–800)")}
                {texto("vocabulario", "Vocabulário preferido e termos a evitar", true)}
                {texto("exemplos", "Exemplos de conversas desejadas", true)}
              </section>
            </TabsContent>
            <TabsContent value="conhecimento">
              <section className={caixa}>
                <p className="text-sm text-muted-foreground">
                  Preencha com informações aprovadas pela equipe: apresentação da MiMo, produtos,
                  FAQ e respostas autorizadas. Dúvidas sem resposta aprovada seguem para a equipe.
                </p>
                {texto("conhecimento", "Conhecimento aprovado", true)}
                {texto("restricoes", "Restrições e limites", true)}
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={cfg.conhecimentoRevisado}
                    onChange={(e) => editar("conhecimentoRevisado", e.target.checked)}
                  />
                  A equipe revisou este conhecimento
                </label>
                <PoliticaComercialAgente
                  value={cfg.politicaComercial}
                  onChange={(v) => editar("politicaComercial", v)}
                />
                <fieldset className="space-y-2 rounded-lg border p-3">
                  <legend className="px-1 text-sm font-medium">Compra para consumo próprio</legend>
                  <p className="text-sm text-muted-foreground">
                    Enviado só a quem diz que quer comprar para si. Sem link revisado e cupom (ou
                    desconto autoaplicado no link), a conversa segue para a equipe sem prometer
                    desconto.
                  </p>
                  <Input
                    aria-label="Link do site de compra (https)"
                    placeholder="Link do site de compra (https)"
                    value={cfg.varejo?.url ?? ""}
                    onChange={(e) => {
                      const url = e.target.value.trim();
                      editar(
                        "varejo",
                        url
                          ? {
                              cupom: null,
                              cupomAutoaplicado: false,
                              revisado: false,
                              ...cfg.varejo,
                              url,
                            }
                          : null,
                      );
                    }}
                  />
                  <Input
                    aria-label="Cupom de desconto"
                    placeholder="Cupom de desconto"
                    disabled={!cfg.varejo}
                    value={cfg.varejo?.cupom ?? ""}
                    onChange={(e) =>
                      cfg.varejo &&
                      editar("varejo", { ...cfg.varejo, cupom: e.target.value.trim() || null })
                    }
                  />
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      disabled={!cfg.varejo}
                      checked={!!cfg.varejo?.cupomAutoaplicado}
                      onChange={(e) =>
                        cfg.varejo &&
                        editar("varejo", { ...cfg.varejo, cupomAutoaplicado: e.target.checked })
                      }
                    />
                    O link já aplica o desconto automaticamente
                  </label>
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      disabled={!cfg.varejo}
                      checked={!!cfg.varejo?.revisado}
                      onChange={(e) =>
                        cfg.varejo &&
                        editar("varejo", { ...cfg.varejo, revisado: e.target.checked })
                      }
                    />
                    A equipe aprovou este link e cupom
                  </label>
                </fieldset>
                <MateriaisAgente
                  materiais={p.materiais ?? []}
                  selecionados={cfg.materiais}
                  selecionar={(ids) => editar("materiais", ids)}
                />
                <p className="text-sm text-muted-foreground">
                  Áudios são transcritos quando a integração está configurada. Outros uploads não
                  são interpretados. Materiais devem ser aprovados e mantidos privados.
                </p>
              </section>
              <div className="mt-4">
                <ConfigAudioAgente />
              </div>
            </TabsContent>
            <TabsContent value="comportamento">
              <section className={caixa}>
                <p className="text-sm">
                  Entrada: somente novos contatos após a ativação. Contatos antigos e atendimento
                  humano exigem ação explícita. Sem retomadas automáticas e sem exigir CNPJ.
                </p>
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-medium">Campos para pré-qualificação</legend>
                  {camposAgente.map((k) => (
                    <label key={k} className="flex gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={cfg.campos.includes(k)}
                        onChange={(e) =>
                          editar(
                            "campos",
                            e.target.checked
                              ? [...cfg.campos, k]
                              : cfg.campos.filter((c) => c !== k),
                          )
                        }
                      />
                      {rotulos[k]}
                    </label>
                  ))}
                </fieldset>
                <div className="grid gap-4 sm:grid-cols-2">
                  {numero("silencioSegundos", "Segundos de silêncio")}
                  {numero("agrupamentoSegundos", "Limite de agrupamento (até 20 segundos)")}
                  {numero("digitandoMinMs", "Digitando: mínimo em ms")}
                  {numero("digitandoMaxMs", "Digitando: máximo em ms")}
                  {numero("maxMensagens", "Limite de respostas por conversa")}
                  {numero("limiteDiario", "Limite diário de gerações")}
                </div>
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={cfg.digitando}
                    onChange={(e) => editar("digitando", e.target.checked)}
                  />
                  Mostrar “digitando”
                </label>
                <div className="space-y-2">
                  <h2 className="font-medium">Horários humanos · São Paulo</h2>
                  {cfg.horarios.map((h, i) => (
                    <div key={i} className="flex flex-wrap gap-2">
                      <select
                        aria-label="Dia"
                        className={mimoCampo}
                        value={h.dia}
                        onChange={(e) =>
                          editar(
                            "horarios",
                            cfg.horarios.map((x, j) =>
                              j === i ? { ...x, dia: Number(e.target.value) } : x,
                            ),
                          )
                        }
                      >
                        {["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"].map(
                          (d, k) => (
                            <option value={k} key={d}>
                              {d}
                            </option>
                          ),
                        )}
                      </select>
                      <Input
                        aria-label="Início"
                        className="w-32"
                        type="time"
                        value={h.inicio}
                        onChange={(e) =>
                          editar(
                            "horarios",
                            cfg.horarios.map((x, j) =>
                              j === i ? { ...x, inicio: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <Input
                        aria-label="Fim"
                        className="w-32"
                        type="time"
                        value={h.fim}
                        onChange={(e) =>
                          editar(
                            "horarios",
                            cfg.horarios.map((x, j) =>
                              j === i ? { ...x, fim: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <Button
                        variant="ghost"
                        onClick={() =>
                          editar(
                            "horarios",
                            cfg.horarios.filter((_, j) => i !== j),
                          )
                        }
                      >
                        Remover
                      </Button>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    onClick={() =>
                      editar("horarios", [
                        ...cfg.horarios,
                        { dia: 1, inicio: "09:00", fim: "18:00" },
                      ])
                    }
                  >
                    Adicionar horário
                  </Button>
                </div>
                {texto("disponibilidade", "Mensagem de disponibilidade da equipe", true)}
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={cfg.encaminhamentoRevisado}
                    onChange={(e) => editar("encaminhamentoRevisado", e.target.checked)}
                  />
                  Encaminhamento revisado: preservar vendedor; sem responsável, fila do gestor
                </label>
              </section>
            </TabsContent>
            <TabsContent value="simulador">
              <div className="grid gap-4 lg:grid-cols-2">
                <section className={caixa}>
                  <h2 className="font-semibold">Simulador sem envios</h2>
                  <p className="text-sm text-muted-foreground">
                    Usa o rascunho salvo e o mesmo processamento da operação. Consome IA. Salve
                    alterações antes de testar.
                  </p>
                  {chaveAnthropic !== undefined && (
                    <p className="text-xs text-muted-foreground">
                      {chaveAnthropic
                        ? "Modelo: Claude Haiku 5.5 (chave configurada), com Gemini de reserva"
                        : "Modelo: Gemini (sem ANTHROPIC_API_KEY)"}
                    </p>
                  )}
                  <div aria-live="polite" className="max-h-96 space-y-3 overflow-auto">
                    {sim.map((m, i) => (
                      <div key={i} className="rounded-lg bg-muted p-3 text-sm">
                        <p>
                          <strong>{m.role === "user" ? "Lead" : "Agente"}:</strong> {m.content}
                        </p>
                        {m.nota && <p className="mt-1 text-xs text-muted-foreground">{m.nota}</p>}
                      </div>
                    ))}
                  </div>
                  {erroSim && (
                    <MimoAviso tom="erro" role="alert">
                      Simulação falhou: {erroSim}
                    </MimoAviso>
                  )}
                  <Textarea
                    aria-label="Mensagem de teste"
                    value={entrada}
                    onChange={(e) => setEntrada(e.target.value)}
                    placeholder="Tenho um empório em Porto Alegre e queria conhecer os produtos."
                  />
                  <div className="flex gap-2">
                    <Button
                      disabled={
                        !!rascunho || simulador.isPending || !entrada.trim() || sim.length >= 28
                      }
                      onClick={enviarSim}
                    >
                      <Send />
                      Simular
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setSim([]);
                        setDados({});
                        setResumo("");
                        setErroSim("");
                      }}
                    >
                      Nova conversa
                    </Button>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={grupoB}
                      disabled={sim.length > 0}
                      onChange={(e) => setGrupoB(e.target.checked)}
                    />
                    Simular o grupo B do piloto A×B (perguntas, catálogo e consultor)
                  </label>
                  <p className="text-sm">{resumo}</p>
                  {Object.entries(dados).map(
                    ([k, d]) =>
                      d && (
                        <p key={k} className="text-sm">
                          {k}: {d.valor}
                          <span className="block text-muted-foreground">
                            Evidência: “{d.evidencia}”
                          </span>
                        </p>
                      ),
                  )}
                </section>
                <section className={caixa}>
                  <h2 className="font-semibold">Entrada em operação</h2>
                  <p className="text-sm">
                    Publique após revisar conhecimento, horários e simulador. A publicação troca as regras na
                    hora, sem pausar o agente nem as conversas. Para ligar o agente pela primeira vez, valide um envio em piloto.
                  </p>
                  <label className="grid gap-2 text-sm">
                    Números internos autorizados (DDI + DDD, separados por vírgula)
                    <Input
                      value={cfg.pilotos.join(",")}
                      onChange={(e) =>
                        editar(
                          "pilotos",
                          e.target.value
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean),
                        )
                      }
                    />
                  </label>
                  <label className="grid gap-2 text-sm">
                    Número comercial confirmado
                    <select
                      className={mimoCampo}
                      value={vinculo}
                      onChange={(e) => setVinculo(e.target.value)}
                    >
                      <option value="">Selecione</option>
                      {vinculos.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.numero_comercial}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      disabled={!!rascunho || !vinculo || !p.config?.publicada || salvar.isPending}
                      onClick={() => agir("ativar", { modo: "piloto", vinculo })}
                    >
                      Ativar piloto interno
                    </Button>
                    <Button
                      disabled={!!rascunho || !vinculo || !p.config?.publicada || salvar.isPending}
                      onClick={() => agir("ativar", { modo: "ativo", vinculo })}
                    >
                      Ativar novos contatos
                    </Button>
                  </div>
                  <h3 className="font-medium">Versões publicadas</h3>
                  {p.versoes.map((v) => (
                    <details key={v.versao} className="text-sm">
                      <summary>
                        Versão {v.versao} · {new Date(v.created_at).toLocaleString("pt-BR")}
                      </summary>
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">
                        {JSON.stringify(v.config, null, 2)}
                      </pre>
                    </details>
                  ))}
                </section>
              </div>
            </TabsContent>
          </>
        )}
        <TabsContent value="operacao" className="space-y-6">
          {p.gestor && (
            <AuditoriaAgente
              ocupado={salvar.isPending}
              assumir={(conversa) => agir("assumir", { conversa })}
            />
          )}
          <ConversasAgente painel={p} ocupado={salvar.isPending} agir={agir} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
