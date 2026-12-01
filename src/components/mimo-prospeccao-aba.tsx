import { useMemo, useState } from "react";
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
  previaProspeccaoMimo,
} from "@/lib/mimo-prospeccao.functions";
import {
  campanhaProspeccaoSchema,
  diasUteisRestantes,
  LIMITE_DIARIO_PADRAO,
  renderMensagemProspeccao,
  ROTULO_ENVIO,
  type FiltrosProspeccao,
} from "@/lib/mimo-prospeccao";
import { cn } from "@/lib/utils";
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

/** Prospecção em massa da Carteira por um número de WhatsApp separado do agente. */
export function MimoProspeccaoAba() {
  const qc = useQueryClient();
  const painel = useServerFn(painelProspeccaoMimo);
  const previa = useServerFn(previaProspeccaoMimo);
  const criar = useServerFn(criarProspeccaoMimo);
  const mudar = useServerFn(estadoProspeccaoMimo);
  const [nome, setNome] = useState("");
  const [mensagem, setMensagem] = useState(MENSAGEM_INICIAL);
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
    enabled: !!dados,
  });
  const permitidos = useMemo(() => (dados?.remetentes ?? []).filter((r) => r.permitido), [dados]);
  const remetente = vinculoId || permitidos[0]?.id || "";
  const exemplo = useMemo(
    () =>
      renderMensagemProspeccao(
        mensagem,
        {
          nome: p.data?.exemplos[0]?.nome || "Ana",
          unidade: p.data?.exemplos[0]?.unidade || "Unidade Exemplo",
        },
        () => 0,
      ),
    [mensagem, p.data],
  );
  const atualizar = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["mimo-prospeccao"] }),
      qc.invalidateQueries({ queryKey: ["mimo-prospeccao-previa"] }),
    ]);

  const criacao = useMutation({
    mutationFn: async () => {
      const entrada = campanhaProspeccaoSchema.safeParse({
        nome,
        mensagem,
        vinculoId: remetente,
        limiteDiario: Number(limite),
        filtros,
      });
      if (!entrada.success) throw Error(entrada.error.issues[0]?.message ?? "Confira os campos.");
      return criar({ data: entrada.data });
    },
    onSuccess: async (r) => {
      setAviso({
        tom: "ativo",
        texto: `Campanha criada com ${r.na_fila} contatos na fila. Ela está pausada: confira e clique em "Iniciar envio".`,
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
        className={cn(mimoCartao, "space-y-4")}
        onSubmit={(e) => {
          e.preventDefault();
          setAviso(null);
          criacao.mutate();
        }}
      >
        <div>
          <h2 className="font-display text-lg">Nova campanha</h2>
          <p className="text-sm text-muted-foreground">
            Envia uma mensagem para as unidades ainda não abordadas da Carteira (
            {dados.naoAbordadas} no total), um contato por unidade.
          </p>
        </div>
        {permitidos.length === 0 ? (
          <MimoAviso tom="atencao">
            Conecte um segundo número de WhatsApp para a prospecção em WhatsApp &gt; Números
            comerciais, com a finalidade &quot;Entrada&quot;. O número do agente de atendimento não
            pode ser usado, para não correr risco de bloqueio.
          </MimoAviso>
        ) : null}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="prospeccao-nome">Nome da campanha</Label>
            <Input
              id="prospeccao-nome"
              value={nome}
              maxLength={120}
              placeholder="Ex.: Franquias SP - dezembro"
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="prospeccao-numero">Número de envio</Label>
            <select
              id="prospeccao-numero"
              className={mimoCampo}
              value={remetente}
              disabled={permitidos.length === 0}
              onChange={(e) => setVinculoId(e.target.value)}
            >
              {permitidos.length === 0 && <option value="">Nenhum número disponível</option>}
              {permitidos.map((r) => (
                <option key={r.id} value={r.id}>
                  +{r.numero}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {campo("Rede", "rede", dados.opcoes.redes)}
          {campo("Grupo", "grupo", dados.opcoes.grupos)}
          {campo("Estado (UF)", "uf", dados.opcoes.ufs)}
          {campo("Classe", "classe", ["A", "B", "C"])}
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
        <div className="space-y-1">
          <Label htmlFor="prospeccao-mensagem">Mensagem</Label>
          <Textarea
            id="prospeccao-mensagem"
            rows={5}
            maxLength={1500}
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Use {"{nome}"} para o primeiro nome do contato e {"{unidade}"} para o nome da unidade.
            Opções entre chaves, como {"{Olá|Oi}"}, são sorteadas a cada envio: mensagens variadas
            reduzem o risco de bloqueio.
          </p>
        </div>
        <div className="rounded-xl bg-muted/60 p-3 text-sm">
          <p className="text-xs text-muted-foreground">Como o contato recebe</p>
          <p className="mt-1 whitespace-pre-wrap" data-testid="exemplo-mensagem">
            {exemplo}
          </p>
        </div>
        {p.isPending ? (
          <p className="text-sm text-muted-foreground">Contando contatos…</p>
        ) : p.isError ? (
          <MimoAviso tom="erro">{mensagemErro(p.error)}</MimoAviso>
        ) : (
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Prévia da campanha">
            <MimoIndicador rotulo="Unidades no filtro" valor={p.data.unidades} />
            <MimoIndicador rotulo="Contatos que entram na fila" valor={p.data.naFila} />
            <MimoIndicador rotulo="Unidades sem celular" valor={p.data.semCelular} />
            <MimoIndicador
              rotulo="Fora da fila (já lead, já abordado ou repetido)"
              valor={p.data.jaLeads + p.data.jaAbordados + p.data.repetidos}
            />
          </dl>
        )}
        {p.data && p.data.naFila > 0 && (
          <p className="text-sm text-muted-foreground">
            Com {Number(limite) || LIMITE_DIARIO_PADRAO} mensagens por dia, a fila leva cerca de{" "}
            {diasUteisRestantes(p.data.naFila, Number(limite) || LIMITE_DIARIO_PADRAO)} dias úteis.
          </p>
        )}
        <Button
          type="submit"
          disabled={criacao.isPending || permitidos.length === 0 || !p.data?.naFila}
        >
          <Send aria-hidden="true" />
          {criacao.isPending ? "Criando…" : "Criar campanha (pausada)"}
        </Button>
      </form>

      <MimoRecolhivel titulo="Como o envio funciona">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            A campanha nasce pausada. Nada sai antes de você clicar em &quot;Iniciar envio&quot;.
          </li>
          <li>
            Segunda a sexta, das 9h às 18h, uma mensagem por vez, com intervalos irregulares de pelo
            menos 6 minutos.
          </li>
          <li>O limite diário vale para o número de envio, somando todas as campanhas.</li>
          <li>
            Cada telefone recebe uma única mensagem, mesmo em campanhas diferentes. Quem já é lead
            no painel fica fora.
          </li>
          <li>
            Após o envio, a unidade passa para &quot;Em contato&quot; e a mensagem aparece no
            histórico dela.
          </li>
          <li>Quando o contato responde, ele entra como lead no painel pelo número de envio.</li>
          <li>
            Se o número desconectar, a campanha pausa sozinha e avisa aqui. Nenhum envio é repetido
            automaticamente.
          </li>
        </ul>
      </MimoRecolhivel>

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
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <MimoSelo tom={TOM_ESTADO[c.estado]}>{ROTULO_ESTADO[c.estado]}</MimoSelo>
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
            <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <MimoIndicador rotulo="Na fila" valor={c.contagem.pendente + c.contagem.enviando} />
              <MimoIndicador rotulo="Enviadas" valor={c.contagem.enviada} />
              <MimoIndicador rotulo="Sem confirmação" valor={c.contagem.incerta} />
              <MimoIndicador rotulo="Recusadas" valor={c.contagem.falha} />
              <MimoIndicador rotulo="Não enviadas" valor={c.contagem.pulada} />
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
              </TableCell>
              <TableCell className="tabular-nums">{dataHora(e.enviado_em)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
