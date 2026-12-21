import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleDashed,
  Clock,
  ListChecks,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, mimoCartao } from "@/components/mimo-ui";
import { ROTULO_PAPEL, type PapelMimo } from "@/lib/mimo-acesso";
import { fluxoCreditoMimo, salvarFluxoCreditoMimo } from "@/lib/mimo-credito-historico.functions";
import {
  MAX_APROVADORES_ETAPA,
  MAX_ETAPAS_CREDITO,
  ROTULO_DECISAO_CREDITO,
  salvarFluxoSchema,
  type SituacaoEtapa,
} from "@/lib/mimo-credito-historico";

/**
 * Etapas de aprovação da análise de crédito: quem aprova cada etapa e onde a análise está parada,
 * para o comercial acompanhar (ex.: Administrativo = Pessoa A, depois Diretoria = Pessoa B).
 */
const CHAVE_FLUXO = ["mimo-analise-credito", "fluxo"] as const;

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });
const ou = (nomes: string[]) =>
  nomes.length <= 1 ? (nomes[0] ?? "") : `${nomes.slice(0, -1).join(", ")} ou ${nomes.at(-1)}`;
const msg = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

function IconeEtapa({ s }: { s: SituacaoEtapa }) {
  const cls = "size-4 shrink-0";
  if (s.status === "aprovado")
    return <Check aria-hidden="true" className={cn(cls, "text-success")} />;
  if (s.status === "aprovado_com_condicao")
    return <Check aria-hidden="true" className={cn(cls, "text-[var(--warning)]")} />;
  if (s.status === "negado")
    return <X aria-hidden="true" className={cn(cls, "text-destructive")} />;
  if (s.status === "aguardando")
    return <Clock aria-hidden="true" className={cn(cls, "text-primary")} />;
  return <CircleDashed aria-hidden="true" className={cn(cls, "text-muted-foreground")} />;
}

/** Texto da etapa: quem decidiu e quando, ou de quem a análise está esperando. */
function textoEtapa(s: SituacaoEtapa) {
  if (s.status === "pendente") return `Depois: ${ou(s.aprovadores)}`;
  if (s.status === "aguardando") return `Aguardando ${ou(s.aprovadores)}`;
  const quando = s.decididoEm ? ` em ${dataHora(s.decididoEm)}` : "";
  const base = `${ROTULO_DECISAO_CREDITO[s.status]} por ${s.decididoPor ?? "—"}${quando}`;
  return s.status === "negado" && s.atual
    ? `${base} · ${ou(s.aprovadores)} pode decidir de novo`
    : base;
}

/** Linha das etapas da análise, com a etapa onde está parada destacada. */
export function EtapasAnalise({ etapas, anulada }: { etapas: SituacaoEtapa[]; anulada: boolean }) {
  if (!etapas.length) return null;
  return (
    <section aria-label="Etapas de aprovação" className="space-y-2">
      <h3 className="text-xs text-muted-foreground">Etapas de aprovação</h3>
      <ol className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
        {etapas.map((s) => {
          const parada = s.atual && !anulada;
          return (
            <li
              key={s.numero}
              aria-current={parada ? "step" : undefined}
              className={cn(
                "space-y-1 rounded-xl border p-3 text-sm",
                parada ? "border-primary bg-primary/5" : "border-border",
              )}
            >
              <p className="flex items-center gap-2 font-medium">
                <IconeEtapa s={s} />
                {s.numero}. {s.nome}
                {parada && s.status === "aguardando" && (
                  <span className="ml-auto text-xs font-normal text-primary">Parada aqui</span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">{textoEtapa(s)}</p>
              {s.condicao && s.status !== "pendente" && (
                <p className="whitespace-pre-wrap text-xs">{s.condicao}</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

type Rascunho = { chave: number; nome: string; aprovadores: string[] };
let proximaChave = 1;
const nova = (nome: string, aprovadores: string[] = []): Rascunho => ({
  chave: proximaChave++,
  nome,
  aprovadores,
});

function EditorFluxo({
  versao,
  inicial,
  candidatos,
  onFechar,
}: {
  versao: number;
  inicial: Rascunho[];
  candidatos: { id: string; nome: string; papel: string }[];
  onFechar: () => void;
}) {
  const client = useQueryClient();
  const salvar = useServerFn(salvarFluxoCreditoMimo);
  const [etapas, setEtapas] = useState(inicial);
  const mudar = (i: number, f: (e: Rascunho) => Rascunho) =>
    setEtapas((lista) => lista.map((e, j) => (j === i ? f(e) : e)));
  const mover = (i: number, d: -1 | 1) =>
    setEtapas((lista) => {
      const l = [...lista];
      [l[i], l[i + d]] = [l[i + d], l[i]];
      return l;
    });
  const envio = useMutation({
    mutationFn: async () => {
      const dados = {
        versao,
        etapas: etapas.map(({ nome, aprovadores }) => ({ nome, aprovadores })),
      };
      const v = salvarFluxoSchema.safeParse(dados);
      if (!v.success) throw Error(v.error.issues[0]?.message ?? "Confira as etapas.");
      await salvar({ data: dados });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["mimo-analise-credito"] });
      onFechar();
    },
    onError: () => void client.invalidateQueries({ queryKey: CHAVE_FLUXO }),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        envio.mutate();
      }}
    >
      {etapas.length === 0 && (
        <MimoAviso>
          Sem etapas, cada análise tem uma decisão única (como hoje). Salve assim para desligar as
          etapas.
        </MimoAviso>
      )}
      {etapas.map((e, i) => (
        <fieldset key={e.chave} className="space-y-2 rounded-xl border border-border p-3">
          <legend className="px-1 text-sm font-medium">Etapa {i + 1}</legend>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid flex-1 gap-1 text-sm">
              Nome da etapa
              <Input
                maxLength={40}
                value={e.nome}
                placeholder="Ex.: Administrativo, Diretoria"
                onChange={(ev) => mudar(i, (x) => ({ ...x, nome: ev.target.value }))}
              />
            </label>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={`Subir etapa ${i + 1}`}
              disabled={i === 0}
              onClick={() => mover(i, -1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={`Descer etapa ${i + 1}`}
              disabled={i === etapas.length - 1}
              onClick={() => mover(i, 1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={`Remover etapa ${i + 1}`}
              onClick={() => setEtapas((l) => l.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          <div className="space-y-1 text-sm">
            <p className="text-xs text-muted-foreground">
              Quem aprova esta etapa (até {MAX_APROVADORES_ETAPA}; qualquer um deles decide)
            </p>
            {candidatos.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhum administrador, gestor ou administrativo ativo.
              </p>
            ) : (
              <div className="grid gap-1 sm:grid-cols-2">
                {candidatos.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={e.aprovadores.includes(c.id)}
                      onChange={(ev) =>
                        mudar(i, (x) => ({
                          ...x,
                          aprovadores: ev.target.checked
                            ? [...x.aprovadores, c.id]
                            : x.aprovadores.filter((id) => id !== c.id),
                        }))
                      }
                    />
                    {c.nome}
                    <span className="text-xs text-muted-foreground">
                      {ROTULO_PAPEL[c.papel as PapelMimo] ?? c.papel}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </fieldset>
      ))}
      {envio.isError && (
        <MimoAviso tom="erro" role="alert">
          {msg(envio.error, "Não foi possível salvar as etapas.")}
        </MimoAviso>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={etapas.length >= MAX_ETAPAS_CREDITO}
          onClick={() => setEtapas((l) => [...l, nova("")])}
        >
          <Plus aria-hidden="true" /> Adicionar etapa
        </Button>
        <Button disabled={envio.isPending}>
          {envio.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
          Salvar etapas
        </Button>
        <Button type="button" variant="ghost" onClick={onFechar} disabled={envio.isPending}>
          Cancelar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Trocar quem aprova vale também para as análises em andamento (ex.: alguém saiu da empresa).
        Mudar o número de etapas vale só para as análises anexadas daqui em diante.
      </p>
    </form>
  );
}

/** Etapas vigentes, para todos verem; administração e gestão editam. */
export function FluxoCredito() {
  const carregar = useServerFn(fluxoCreditoMimo);
  const q = useQuery({ queryKey: CHAVE_FLUXO, queryFn: () => carregar() });
  const [editando, setEditando] = useState<Rascunho[] | null>(null);
  const d = q.data;
  if (!d) return null;
  if (!d.disponivel) return d.podeEditar ? <MimoAviso tom="atencao">{d.mensagem}</MimoAviso> : null;
  if (!d.podeEditar && d.etapas.length === 0) return null;
  return (
    <section className={cn(mimoCartao, "space-y-3")} aria-labelledby="fluxo-credito-titulo">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="fluxo-credito-titulo" className="flex items-center gap-2 text-lg">
          <ListChecks aria-hidden="true" className="size-5" /> Etapas de aprovação
        </h2>
        {d.podeEditar && !editando && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setEditando(
                d.etapas.length
                  ? d.etapas.map((e) =>
                      nova(
                        e.nome,
                        e.aprovadores.map((a) => a.id),
                      ),
                    )
                  : [nova("Administrativo"), nova("Diretoria")],
              )
            }
          >
            {d.etapas.length ? "Editar etapas" : "Configurar etapas"}
          </Button>
        )}
      </div>
      {editando ? (
        <EditorFluxo
          key={d.versao}
          versao={d.versao}
          inicial={editando}
          candidatos={d.candidatos}
          onFechar={() => setEditando(null)}
        />
      ) : d.etapas.length ? (
        <ol className="flex flex-wrap items-center gap-2 text-sm">
          {d.etapas.map((e, i) => (
            <li key={e.nome} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">→</span>}
              <span className="rounded-lg border border-border px-2 py-1">
                <strong>{e.nome}</strong>: {e.aprovadores.map((a) => a.nome).join(", ")}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">
          Sem etapas: cada análise tem uma decisão única. Configure as etapas (ex.: Administrativo →
          Diretoria) para o comercial ver em que etapa cada análise está e quem aprova.
        </p>
      )}
    </section>
  );
}
