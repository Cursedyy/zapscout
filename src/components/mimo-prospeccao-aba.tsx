import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Pause, Play, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  criarProspeccaoMimo,
  enviosProspeccaoMimo,
  estadoProspeccaoMimo,
  painelProspeccaoMimo,
  previaMensalMimo,
  previaProspeccaoMimo,
} from "@/lib/mimo-prospeccao.functions";
import {
  campanhaAgendada,
  campanhaProspeccaoSchema,
  diasUteisRestantes,
  inicioProximoMes,
  LIMITE_DIARIO_PADRAO,
  mesDaCampanha,
  renderMensagemProspeccao,
  ROTULO_ENVIO,
  type FiltrosProspeccao,
} from "@/lib/mimo-prospeccao";
import { avisoSemArte } from "@/lib/mimo-campanhas";
import { cn } from "@/lib/utils";
import { MimoRedesRespostas } from "./mimo-redes-respostas";
import {
  MimoAviso,
  MimoIndicador,
  MimoRecolhivel,
  MimoSelo,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "./mimo-ui";

const MENSAGEM_INICIAL =
  "{Olá|Oi}, {nome}! Aqui é da MiMo, alimentos infantis sem açúcar. " +
  "Estamos falando com as unidades {unidade} para apresentar nossa linha para revenda. " +
  "{Posso te enviar o catálogo?|Posso te mandar nosso catálogo?}";
const MENSAGEM_MENSAL =
  "{Olá|Oi}, {nome}! Aqui é da MiMo, alimentos infantis sem açúcar. " +
  "{Passando para contar as novidades deste mês para a sua loja.|Temos novidades deste mês para a sua loja.} " +
  "Posso te mostrar? Se preferir não receber mensagens, responda SAIR.";
const LIMITE_MENSAL = 10;
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const TOM_ESTADO: Record<string, MimoTom> = {
  ativa: "ativo",
  pausada: "atencao",
  concluida: "neutro",
};
const ROTULO_ESTADO: Record<string, string> = {
  ativa: "Enviando",
  pausada: "Pausada",
  concluida: "Concluída",
};
const mensagemErro = (e: unknown) =>
  e instanceof Error && e.message ? e.message : "Não foi possível concluir.";
const dataHora = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const milhar = (n: number) => n.toLocaleString("pt-BR");
/** 5553912804240 → +55 (53) 91280-4240; outros formatos ficam como vieram, com +. */
export function telefoneLegivel(numero: string) {
  const d = numero.replace(/\D/g, "");
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : `+${d}`;
}
const MOTIVOS: Record<string, string> = {
  "É o número do agente de atendimento.":
    "Atende os clientes com a IA. Fica fora para não ser bloqueado.",
  "Número pessoal de vendedor.":
    'WhatsApp de vendedor (finalidade "Fechamento"): as respostas não viram lead.',
  "Número ainda não confirmado.": "Ainda não confirmado em WhatsApp.",
  "Não foi possível conferir o número do agente.":
    "Não deu para conferir qual é o número da IA. Atualize a página.",
};
const motivoLegivel = (motivo: string) => MOTIVOS[motivo] ?? motivo;

function Passo({
  numero,
  titulo,
  children,
}: {
  numero: number;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3" aria-label={titulo}>
      <h3 className="flex items-center gap-2 font-medium">
        <span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground"
        >
          {numero}
        </span>
        {titulo}
      </h3>
      {children}
    </section>
  );
}

/** Prospecção em massa da Carteira por um número de WhatsApp separado do agente. */
export function MimoProspeccaoAba() {
  const qc = useQueryClient();
  const painel = useServerFn(painelProspeccaoMimo);
  const previa = useServerFn(previaProspeccaoMimo);
  const previaMensal = useServerFn(previaMensalMimo);
  const criar = useServerFn(criarProspeccaoMimo);
  const mudar = useServerFn(estadoProspeccaoMimo);
  const [nome, setNome] = useState("");
  const [mensagem, setMensagem] = useState(MENSAGEM_INICIAL);
  const [doMes, setDoMes] = useState(false);
  const [inicio, setInicio] = useState(() => inicioProximoMes());
  const [vinculoId, setVinculoId] = useState("");
  const [limite, setLimite] = useState(String(LIMITE_DIARIO_PADRAO));
  const [filtros, setFiltros] = useState<FiltrosProspeccao>({
    rede: "",
    grupo: "",
    uf: "",
    classe: "",
  });
  const [aviso, setAviso] = useState<{ tom: MimoTom; texto: string } | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["mimo-prospeccao"],
    queryFn: () => painel(),
    refetchInterval: 60000,
  });
  const dados = q.data?.disponivel ? q.data : null;
  const p = useQuery({
    queryKey: ["mimo-prospeccao-previa", filtros],
    queryFn: () => previa({ data: filtros }),
    enabled: !!dados && !doMes,
  });
  const permitidos = useMemo(() => (dados?.remetentes ?? []).filter((r) => r.permitido), [dados]);
  const remetente = vinculoId || permitidos[0]?.id || "";
  const pm = useQuery({
    queryKey: ["mimo-prospeccao-previa", "mes", filtros, inicio, remetente],
    queryFn: () => previaMensal({ data: { filtros, inicio, vinculoId: remetente } }),
    enabled: !!dados && doMes && !!inicio && !!remetente,
  });
  const alvo = doMes ? pm : p;
  const trocarTipo = (mes: boolean) => {
    setDoMes(mes);
    // Só troca o que a pessoa ainda não mexeu.
    setMensagem((m) =>
      m === MENSAGEM_INICIAL || m === MENSAGEM_MENSAL
        ? mes
          ? MENSAGEM_MENSAL
          : MENSAGEM_INICIAL
        : m,
    );
    setLimite((l) =>
      l === String(LIMITE_DIARIO_PADRAO) || l === String(LIMITE_MENSAL)
        ? String(mes ? LIMITE_MENSAL : LIMITE_DIARIO_PADRAO)
        : l,
    );
  };
  const limiteNumero = Number(limite) || LIMITE_DIARIO_PADRAO;
  const nomePadrao = `${
    [filtros.rede, filtros.grupo, filtros.uf, filtros.classe && `Classe ${filtros.classe}`]
      .filter(Boolean)
      .join(" · ") || "Toda a Carteira"
  } · ${
    doMes && inicio
      ? mesDaCampanha(inicio)
      : new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
  }`;
  const exemplo = useMemo(
    () =>
      renderMensagemProspeccao(
        mensagem,
        {
          nome: alvo.data?.exemplos[0]?.nome || "Ana",
          unidade: alvo.data?.exemplos[0]?.unidade || "Unidade Exemplo",
        },
        () => 0,
      ),
    [mensagem, alvo.data],
  );
  const atualizar = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["mimo-prospeccao"] }),
      qc.invalidateQueries({ queryKey: ["mimo-prospeccao-previa"] }),
    ]);

  const criacao = useMutation({
    mutationFn: async () => {
      const entrada = campanhaProspeccaoSchema.safeParse({
        nome: nome.trim() || nomePadrao,
        mensagem,
        vinculoId: remetente,
        limiteDiario: Number(limite),
        filtros,
        ...(doMes && { inicio }),
      });
      if (!entrada.success) throw Error(entrada.error.issues[0]?.message ?? "Confira os campos.");
      return criar({ data: entrada.data });
    },
    onSuccess: async (r) => {
      setAviso({
        tom: "ativo",
        texto: `Campanha criada com ${r.na_fila} contatos na fila. Para começar, clique em "Iniciar envio" na campanha abaixo.`,
      });
      setNome("");
      await atualizar();
    },
    onError: (e) => setAviso({ tom: "erro", texto: mensagemErro(e) }),
  });
  const estado = useMutation({
    mutationFn: (v: { id: string; estado: "ativa" | "pausada" }) => mudar({ data: v }),
    onSuccess: async (r) => {
      setAviso({
        tom: "ativo",
        texto:
          r.estado === "ativa"
            ? "Envio iniciado. As mensagens saem aos poucos, em horário comercial."
            : "Campanha pausada. Nenhuma nova mensagem sai.",
      });
      await atualizar();
    },
    onError: (e) => setAviso({ tom: "erro", texto: mensagemErro(e) }),
  });

  if (q.isPending)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando a prospecção…
      </p>
    );
  if (q.isError) return <MimoAviso tom="erro">{mensagemErro(q.error)}</MimoAviso>;
  if (!dados)
    return (
      <MimoAviso tom="atencao">
        A prospecção em massa ainda não foi ativada no banco de dados. Falta aplicar a migração
        0073.
      </MimoAviso>
    );

  const campo = (rotulo: string, chave: keyof FiltrosProspeccao, valores: string[]) => (
    <div className="space-y-1">
      <Label htmlFor={`prospeccao-${chave}`}>{rotulo}</Label>
      <select
        id={`prospeccao-${chave}`}
        className={mimoCampo}
        value={filtros[chave]}
        onChange={(e) => setFiltros((f) => ({ ...f, [chave]: e.target.value }))}
      >
        <option value="">Todas</option>
        {valores.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-5">
      {aviso && <MimoAviso tom={aviso.tom}>{aviso.texto}</MimoAviso>}
      <form
        className={cn(mimoCartao, "space-y-6")}
        onSubmit={(e) => {
          e.preventDefault();
          setAviso(null);
          criacao.mutate();
        }}
      >
        <div>
          <h2 className="font-display text-lg">Nova campanha</h2>
          <p className="text-sm text-muted-foreground">
            Três passos. Nada é enviado até você clicar em &quot;Iniciar envio&quot; na campanha.
          </p>
        </div>

        {dados.mensal && (
          <fieldset className="space-y-2" aria-label="Tipo de campanha">
            {[
              {
                mes: false,
                titulo: "Primeiro contato",
                texto: "Lojas que ainda não receberam nada. Uma mensagem por telefone, uma vez só.",
              },
              {
                mes: true,
                titulo: "Campanha do mês",
                texto: "Só quem já respondeu a um disparo nosso. Uma mensagem por mês.",
              },
            ].map((t) => (
              <label
                key={t.titulo}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm",
                  doMes === t.mes && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="prospeccao-tipo"
                  className="mt-1"
                  checked={doMes === t.mes}
                  onChange={() => trocarTipo(t.mes)}
                />
                <span>
                  <span className="block font-medium">{t.titulo}</span>
                  <span className="block text-xs text-muted-foreground">{t.texto}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        <Passo numero={1} titulo="Quem vai receber">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {campo("Rede", "rede", dados.opcoes.redes)}
            {campo("Grupo", "grupo", dados.opcoes.grupos)}
            {campo("Estado (UF)", "uf", dados.opcoes.ufs)}
            {campo("Classe", "classe", ["A", "B", "C"])}
          </div>
          {doMes && (
            <div className="space-y-1 sm:max-w-xs">
              <Label htmlFor="prospeccao-inicio">Começa em</Label>
              <Input
                id="prospeccao-inicio"
                type="date"
                required
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Pode criar e iniciar antes: nada sai até esse dia. O que sobrar no fim do mês não é
                enviado.
              </p>
            </div>
          )}
          {doMes ? (
            pm.isError ? (
              <MimoAviso tom="erro">{mensagemErro(pm.error)}</MimoAviso>
            ) : !pm.data ? (
              <p className="text-sm text-muted-foreground">
                {inicio ? "Contando contatos…" : "Escolha o dia de início."}
              </p>
            ) : (
              <div className="rounded-xl bg-muted/60 p-3 text-sm" aria-label="Prévia da campanha">
                <p>
                  <strong className="text-base tabular-nums">{milhar(pm.data.naFila)}</strong>{" "}
                  {pm.data.naFila === 1 ? "contato vai" : "contatos vão"} receber a mensagem
                  {pm.data.naFila > 0 &&
                    `, em cerca de ${diasUteisRestantes(pm.data.naFila, limiteNumero)} dias úteis`}
                  .
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ficam de fora: {milhar(pm.data.automaticas)} que só responderam com mensagem
                  automática, {milhar(pm.data.sairam)} que pediram para sair,{" "}
                  {milhar(pm.data.semInteresse)} sem interesse e {milhar(pm.data.jaNoMes)} já na
                  campanha desse mês.
                </p>
                {pm.data.outroChip > 0 && (
                  <p className="mt-1 text-xs text-[var(--warning)]">
                    Mais {milhar(pm.data.outroChip)} responderam a outro chip. Escolha esse chip no
                    passo 3 e crie outra campanha para falar com eles.
                  </p>
                )}
                {pm.data.naFila > 0 && (
                  <p
                    className={cn(
                      "mt-1 text-xs",
                      pm.data.semArte.length && "text-[var(--warning)]",
                    )}
                  >
                    {pm.data.semArte.length
                      ? `${avisoSemArte(pm.data.semArte, inicio)} Sem ela, o envio não inicia.`
                      : "Arte pronta: vai junto a que está em Marketing › Campanhas."}
                  </p>
                )}
              </div>
            )
          ) : p.isPending ? (
            <p className="text-sm text-muted-foreground">Contando lojas…</p>
          ) : p.isError ? (
            <MimoAviso tom="erro">{mensagemErro(p.error)}</MimoAviso>
          ) : (
            <div className="rounded-xl bg-muted/60 p-3 text-sm" aria-label="Prévia da campanha">
              <p>
                <strong className="text-base tabular-nums">{milhar(p.data.naFila)}</strong>{" "}
                {p.data.naFila === 1 ? "contato vai" : "contatos vão"} receber a mensagem
                {p.data.naFila > 0 &&
                  `, em cerca de ${diasUteisRestantes(p.data.naFila, limiteNumero)} dias úteis`}
                .
              </p>
              {p.data.unidades > p.data.naFila && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Ficam de fora: {milhar(p.data.semCelular)} sem celular cadastrado e{" "}
                  {milhar(p.data.jaLeads + p.data.jaAbordados + p.data.repetidos)} que já são leads,
                  já foram abordadas ou repetem telefone.
                </p>
              )}
            </div>
          )}
        </Passo>

        <Passo numero={2} titulo="Mensagem">
          <Textarea
            id="prospeccao-mensagem"
            aria-label="Mensagem"
            rows={4}
            maxLength={1500}
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {"{nome}"} vira o nome do contato e {"{unidade}"} o nome da loja. {"{Olá|Oi}"} sorteia
            uma das opções a cada envio, o que ajuda a evitar bloqueio.
          </p>
          <div className="rounded-xl bg-muted/60 p-3 text-sm">
            <p className="text-xs text-muted-foreground">Exemplo de como chega</p>
            <p className="mt-1 whitespace-pre-wrap" data-testid="exemplo-mensagem">
              {exemplo}
            </p>
          </div>
        </Passo>

        <Passo numero={3} titulo="Número que envia">
          {doMes && (
            <p className="text-xs text-muted-foreground">
              A campanha do mês vai só para quem respondeu ao chip escolhido. Crie uma campanha para
              cada chip.
            </p>
          )}
          {permitidos.length === 0 && (
            <MimoAviso tom="atencao">
              <p>
                Nenhum número pode enviar ainda. O número que atende os clientes com a IA não é
                usado, para ele não ser bloqueado pelo WhatsApp. Conecte um chip em WhatsApp, no
                cartão &quot;Números de disparo&quot;.
              </p>
              <a
                href="/mimo/whatsapp"
                className="mt-2 inline-block font-medium underline underline-offset-4"
              >
                Abrir WhatsApp
              </a>
            </MimoAviso>
          )}
          <fieldset className="space-y-2" aria-label="Número de envio">
            {dados.remetentes.map((r) => (
              <label
                key={r.id}
                className={cn(
                  "flex items-start gap-3 rounded-xl border border-border p-3 text-sm",
                  r.permitido ? "cursor-pointer" : "opacity-70",
                  r.permitido && remetente === r.id && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="prospeccao-numero"
                  className="mt-1"
                  value={r.id}
                  checked={r.permitido && remetente === r.id}
                  disabled={!r.permitido}
                  onChange={() => setVinculoId(r.id)}
                />
                <span>
                  <span className="block font-medium tabular-nums">
                    {telefoneLegivel(r.numero)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {r.permitido ? "Pronto para enviar" : motivoLegivel(r.motivo)}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        </Passo>

        <MimoRecolhivel titulo="Ajustes opcionais: nome e ritmo">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="prospeccao-nome">Nome da campanha</Label>
              <Input
                id="prospeccao-nome"
                value={nome}
                maxLength={120}
                placeholder={nomePadrao}
                onChange={(e) => setNome(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="prospeccao-limite">Mensagens por dia</Label>
              <Input
                id="prospeccao-limite"
                type="number"
                min={1}
                max={100}
                value={limite}
                onChange={(e) => setLimite(e.target.value)}
              />
            </div>
          </div>
        </MimoRecolhivel>

        <Button
          type="submit"
          disabled={criacao.isPending || permitidos.length === 0 || !alvo.data?.naFila}
        >
          <Send aria-hidden="true" />
          {criacao.isPending ? "Criando…" : "Criar campanha"}
        </Button>
      </form>

      <MimoRecolhivel titulo="Como o envio funciona">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            A campanha nasce pausada. Nada sai antes de você clicar em &quot;Iniciar envio&quot;.
          </li>
          <li>
            Segunda a sexta, das 9h às 18h, uma mensagem por vez, com os envios espalhados pelo dia
            em intervalos irregulares (com 10 por dia, um a cada 35 a 55 minutos).
          </li>
          <li>O limite diário vale para o número de envio, somando todas as campanhas.</li>
          <li>
            No primeiro contato, cada telefone recebe uma única mensagem, mesmo em campanhas
            diferentes, e quem já é lead no painel fica fora. A campanha do mês vai só para quem já
            respondeu a esse chip, uma vez por mês, e passa na frente do primeiro contato no mesmo
            chip.
          </li>
          <li>
            Após o envio, a unidade passa para &quot;Em contato&quot; e a mensagem aparece no
            histórico dela.
          </li>
          <li>
            Quando o contato responde, ele entra como lead no painel e o agente das redes responde
            pelo mesmo chip (veja &quot;Respostas das lojas&quot;).
          </li>
          <li>
            Se o número desconectar, a campanha pausa sozinha e avisa aqui. Nenhum envio é repetido
            automaticamente.
          </li>
        </ul>
      </MimoRecolhivel>

      <MimoRedesRespostas />

      <section className="space-y-3" aria-label="Campanhas">
        <h2 className="font-display text-lg">Campanhas</h2>
        {dados.campanhas.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground">
            Nenhuma campanha criada ainda.
          </p>
        )}
        {dados.campanhas.map((c) => (
          <article key={c.id} className={cn(mimoCartao, "space-y-3")} aria-label={c.nome}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-medium">{c.nome}</h3>
                <p className="text-xs text-muted-foreground">
                  {c.numero ? `+${c.numero}` : "Número indisponível"} · até {c.limite_diario} por
                  dia · criada em {dataHora(c.created_at)}
                  {c.inicio &&
                    ` · campanha de ${mesDaCampanha(c.inicio)}, começa em ${dataBr(c.inicio)}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <MimoSelo tom={TOM_ESTADO[c.estado]}>
                  {campanhaAgendada(c) ? "Agendada" : ROTULO_ESTADO[c.estado]}
                </MimoSelo>
                {c.estado === "pausada" && (
                  <Button
                    size="sm"
                    disabled={estado.isPending}
                    onClick={() => estado.mutate({ id: c.id, estado: "ativa" })}
                  >
                    <Play aria-hidden="true" />
                    Iniciar envio
                  </Button>
                )}
                {c.estado === "ativa" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={estado.isPending}
                    onClick={() => estado.mutate({ id: c.id, estado: "pausada" })}
                  >
                    <Pause aria-hidden="true" />
                    Pausar
                  </Button>
                )}
              </div>
            </div>
            {c.aviso && <MimoAviso tom="atencao">{c.aviso}</MimoAviso>}
            <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <MimoIndicador rotulo="Na fila" valor={c.contagem.pendente + c.contagem.enviando} />
              <MimoIndicador rotulo="Enviadas" valor={c.contagem.enviada} />
              <MimoIndicador rotulo="Sem confirmação" valor={c.contagem.incerta} />
              <MimoIndicador rotulo="Recusadas" valor={c.contagem.falha} />
              <MimoIndicador rotulo="Não enviadas" valor={c.contagem.pulada} />
              <MimoIndicador rotulo="Pediram para sair" valor={c.sairam} />
            </dl>
            <p className="whitespace-pre-wrap rounded-xl bg-muted/60 p-3 text-sm">{c.mensagem}</p>
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={aberta === c.id}
              onClick={() => setAberta(aberta === c.id ? null : c.id)}
            >
              {aberta === c.id ? "Ocultar envios" : "Ver envios"}
            </Button>
            {aberta === c.id && <Envios id={c.id} />}
          </article>
        ))}
      </section>
    </div>
  );
}

function Envios({ id }: { id: string }) {
  const listar = useServerFn(enviosProspeccaoMimo);
  const q = useQuery({
    queryKey: ["mimo-prospeccao-envios", id],
    queryFn: () => listar({ data: { id } }),
  });
  if (q.isPending) return <p className="text-sm text-muted-foreground">Carregando envios…</p>;
  if (q.isError) return <MimoAviso tom="erro">{mensagemErro(q.error)}</MimoAviso>;
  if (!q.data.length)
    return <p className="text-sm text-muted-foreground">Nenhuma mensagem processada ainda.</p>;
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <Table aria-label="Envios da campanha">
        <TableHeader>
          <TableRow>
            <TableHead>Unidade</TableHead>
            <TableHead>Contato</TableHead>
            <TableHead>Telefone</TableHead>
            <TableHead>Situação</TableHead>
            <TableHead>Quando</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.data.map((e) => (
            <TableRow key={e.id}>
              <TableCell>{e.unidade || "—"}</TableCell>
              <TableCell>{e.nome || "—"}</TableCell>
              <TableCell className="tabular-nums">+{e.telefone}</TableCell>
              <TableCell>
                {ROTULO_ENVIO[e.estado]}
                {e.motivo ? (
                  <span className="block text-xs text-muted-foreground">{e.motivo}</span>
                ) : null}
                {e.saiu_em && e.estado !== "pulada" ? (
                  <span className="block text-xs font-medium text-destructive">
                    Pediu para sair em {dataHora(e.saiu_em)}: não receberá nova prospecção.
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="tabular-nums">{dataHora(e.enviado_em)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
