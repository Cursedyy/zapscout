import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pause, Play, RefreshCw, Satellite } from "lucide-react";
import { Button } from "./ui/button";
import {
  MimoAviso,
  MimoRecolhivel,
  MimoSelo,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "./mimo-ui";
import { haQuanto } from "@/lib/mimo-redes-agente";
import { cn } from "@/lib/utils";
import {
  aposentarChipCentralMimo,
  configurarChipCentralMimo,
  painelCentralDisparosMimo,
  statusChipsCentralMimo,
} from "@/lib/mimo-central-disparos.functions";
import { descreverJanela, type Janela, type StatusChip } from "@/lib/mimo-central-disparos";
import type { ChipCentral } from "@/lib/mimo-central-disparos.server";
import { FormJanela } from "./mimo-central-janela";
import { MimoCentralCampanhas } from "./mimo-central-campanhas";
import { MimoCentralSair } from "./mimo-central-sair";
import { useReconectarChip } from "./mimo-reconectar-chip";
import { AquecimentoAte } from "./mimo-central-aquecimento";
import { Link } from "@tanstack/react-router";

type Edicao = { id: string; tipo: "apelido" | "janela" | "aposentar" } | null;

/** Status ao vivo dos chips: a mesma consulta na central e no cartão Números de disparo. */
export const CHAVE_STATUS_CHIPS = ["mimo-central-disparos-status"];
const ROTULO_STATUS: Record<StatusChip, { texto: string; tom: MimoTom }> = {
  conectado: { texto: "Conectado", tom: "ativo" },
  desconectado: { texto: "Desconectado", tom: "erro" },
  desconhecido: { texto: "Status incerto", tom: "atencao" },
};
export const ESTADO_CAMPANHA = {
  ativa: "Enviando",
  pausada: "Pausada",
  concluida: "Concluída",
} as const;
export const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Risco com o status ao vivo: desconectado é sempre alto. */
export function riscoDoChip(c: ChipCentral, aoVivo?: { status: StatusChip }) {
  return aoVivo?.status === "desconectado"
    ? { nivel: "alto" as const, motivos: ["WhatsApp desconectado", ...c.risco.motivos] }
    : c.risco;
}
export { ROTULO_STATUS };

/** Dados da central (uma consulta compartilhada por todas as abas da página do WhatsApp). */
export function useCentralDisparos() {
  const painel = useServerFn(painelCentralDisparosMimo),
    statusFn = useServerFn(statusChipsCentralMimo);
  const q = useQuery({
    queryKey: ["mimo-central-disparos"],
    queryFn: () => painel(),
    retry: false,
    refetchInterval: 60_000,
  });
  const status = useQuery({
    queryKey: CHAVE_STATUS_CHIPS,
    queryFn: () => statusFn(),
    retry: false,
    refetchInterval: 120_000,
  });
  const d = q.data?.disponivel ? q.data : null;
  const nomes = new Map(d?.chips.map((c, i) => [c.id, c.apelido || `Chip ${i + 1}`]) ?? []);
  return {
    q,
    status,
    d,
    nomes,
    ativos: d?.chips.filter((c) => c.ativo) ?? [],
    aposentados: d?.chips.filter((c) => !c.ativo) ?? [],
    recarregar: async () => {
      await q.refetch();
    },
  };
}
export type CentralDisparos = ReturnType<typeof useCentralDisparos>;

/** Aviso de carregando/erro/indisponível da central; null quando os dados estão prontos. */
export function EstadoCentral({ central }: { central: CentralDisparos }) {
  const { q, d } = central;
  if (q.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Consultando os chips…
      </p>
    );
  if (q.isError)
    return (
      <MimoAviso tom="erro" role="alert">
        {q.error instanceof Error ? q.error.message : "Não foi possível consultar a central."}
      </MimoAviso>
    );
  if (!d)
    return (
      <MimoAviso tom="atencao">
        {q.data && !q.data.disponivel ? q.data.motivo : "Central indisponível."}
      </MimoAviso>
    );
  return null;
}

/** Botão Atualizar da central (painel e status ao vivo dos chips). */
export function AtualizarCentral({ central }: { central: CentralDisparos }) {
  const { q, status } = central;
  const girando = q.isFetching || status.isFetching;
  return (
    <Button
      variant="outline"
      disabled={girando}
      onClick={() => {
        void q.refetch();
        void status.refetch();
      }}
    >
      <RefreshCw className={girando ? "motion-safe:animate-spin" : ""} />
      Atualizar
    </Button>
  );
}

/**
 * Aba Chips da central: um cartão por chip de disparo da prospecção em massa, com números do
 * dia, risco de bloqueio e controles (pausar, apelido, janela, agente das redes, aquecimento,
 * aposentar). Toda ação passa por função de servidor e fica no histórico. Gestor só vê.
 */
export function MimoCentralChips({ central }: { central: CentralDisparos }) {
  const configurar = useServerFn(configurarChipCentralMimo),
    aposentar = useServerFn(aposentarChipCentralMimo);
  const { q, status, d, nomes, ativos, aposentados } = central;
  const [edicao, setEdicao] = useState<Edicao>(null),
    [ocupado, setOcupado] = useState(false),
    [erro, setErro] = useState(""),
    [aviso, setAviso] = useState("");
  const trava = useRef(false);

  async function executar(fn: () => Promise<string>) {
    if (trava.current) return;
    trava.current = true;
    setOcupado(true);
    setErro("");
    setAviso("");
    try {
      setAviso(await fn());
      setEdicao(null);
      await q.refetch();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir.");
    } finally {
      trava.current = false;
      setOcupado(false);
    }
  }

  return (
    <section aria-labelledby="central-chips-titulo" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 id="central-chips-titulo" className="flex items-center gap-2 text-lg">
            <Satellite aria-hidden="true" className="size-5 text-primary" />
            Chips de disparo
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Status, envios do dia, fila, respostas e risco de bloqueio de cada chip.{" "}
            {d && !d.podeEditar && "Só o administrador altera."}
          </p>
          {d && (
            <AquecimentoAte
              ativo={d.aquecimento.ativo}
              ate={d.aquecimento.ate}
              podeEditar={d.podeEditar}
              recarregar={central.recarregar}
            />
          )}
        </div>
        <AtualizarCentral central={central} />
      </div>

      <EstadoCentral central={central} />
      {d && ativos.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nenhum chip de disparo conectado. Conecte na aba Números e conexão.
        </p>
      )}
      {d && ativos.length > 0 && (
        <ul
          aria-label="Chips de disparo"
          className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(24rem,1fr))]"
        >
          {ativos.map((c) => (
            <CartaoChip
              key={c.id}
              chip={c}
              nome={nomes.get(c.id) ?? "Chip"}
              aoVivo={status.data?.[c.id]}
              consultando={status.isPending}
              podeEditar={d.podeEditar}
              ocupado={ocupado}
              edicao={edicao?.id === c.id ? edicao.tipo : null}
              abrir={(tipo) => {
                setErro("");
                setEdicao(tipo ? { id: c.id, tipo } : null);
              }}
              pausar={(pausado) =>
                void executar(async () => {
                  await configurar({ data: { vinculoId: c.id, pausado } });
                  return pausado
                    ? `${nomes.get(c.id)}: disparos pausados. As campanhas esperam até você retomar.`
                    : `${nomes.get(c.id)}: disparos retomados.`;
                })
              }
              renomear={(apelido) =>
                void executar(async () => {
                  await configurar({ data: { vinculoId: c.id, apelido } });
                  return apelido ? `Chip renomeado para “${apelido}”.` : "Apelido removido.";
                })
              }
              salvarJanela={(janela) =>
                void executar(async () => {
                  await configurar({ data: { vinculoId: c.id, janela } });
                  return `${nomes.get(c.id)}: ${descreverJanela(janela)}.`;
                })
              }
              porChip={d.porChip}
              alternar={(chave, valor) =>
                void executar(async () => {
                  await configurar({ data: { vinculoId: c.id, [chave]: valor } });
                  const n = nomes.get(c.id);
                  return chave === "redesAgente"
                    ? `${n}: agente das redes ${valor ? "ligado" : "desligado"}.`
                    : `${n}: ${valor ? "volta ao" : "fora do"} aquecimento.`;
                })
              }
              aposentar={(confirmacao) =>
                void executar(async () => {
                  const r = await aposentar({ data: { vinculoId: c.id, confirmacao } });
                  return `${nomes.get(c.id)} aposentado. ${r.campanhas_pausadas} campanha(s) pausada(s).`;
                })
              }
            />
          ))}
        </ul>
      )}

      {aviso && (
        <MimoAviso tom="ativo" role="status">
          {aviso}
        </MimoAviso>
      )}
      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}

      {aposentados.length > 0 && (
        <MimoRecolhivel titulo={`Chips aposentados (${aposentados.length})`}>
          <ul className="space-y-1">
            {aposentados.map((c) => (
              <li key={c.id} className="text-muted-foreground">
                {nomes.get(c.id)} · final {c.final}
                {c.aposentadoEm && ` · aposentado em ${quando(c.aposentadoEm)}`} · {c.recusas}{" "}
                recusa(s), {c.sair} SAIR
              </li>
            ))}
          </ul>
        </MimoRecolhivel>
      )}
    </section>
  );
}

/** Aba Campanhas: tabela de campanhas com as ações no menu ⋯. */
export function MimoCentralCampanhasAba({ central }: { central: CentralDisparos }) {
  const { d, nomes, ativos } = central;
  return (
    <div className="space-y-4">
      <EstadoCentral central={central} />
      {d && (
        <MimoCentralCampanhas
          campanhas={d.campanhas}
          chips={ativos.map((c) => ({ id: c.id, nome: nomes.get(c.id) ?? "Chip" }))}
          nomeChip={(id) => nomes.get(id) ?? "Chip aposentado"}
          podeEditar={d.podeEditar}
          comImagem={d.comImagem}
          recarregar={central.recarregar}
          acoes={<AtualizarCentral central={central} />}
        />
      )}
    </div>
  );
}

/** Aba Lista de SAIR. */
export function MimoCentralSairAba({ central }: { central: CentralDisparos }) {
  const { d, nomes } = central;
  return (
    <div className="space-y-4">
      <EstadoCentral central={central} />
      {d && !d.porChip && (
        <MimoAviso tom="atencao">A lista de SAIR ainda não está disponível.</MimoAviso>
      )}
      {d?.porChip && (
        <MimoCentralSair
          podeEditar={d.podeEditar}
          nomeChip={(id) => (id ? (nomes.get(id) ?? "Chip aposentado") : "—")}
          recarregar={central.recarregar}
        />
      )}
    </div>
  );
}

/** Aba Histórico: toda ação feita na central, com quem fez e quando. */
export function MimoCentralHistorico({ central }: { central: CentralDisparos }) {
  const { d } = central;
  return (
    <section aria-labelledby="central-historico-titulo" className={cn(mimoCartao, "space-y-3")}>
      <h2 id="central-historico-titulo" className="text-lg">
        Histórico da central{d ? ` (${d.auditoria.length})` : ""}
      </h2>
      <EstadoCentral central={central} />
      {d &&
        (d.auditoria.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma ação registrada ainda.</p>
        ) : (
          <ul aria-label="Histórico da central" className="space-y-1 text-sm">
            {d.auditoria.map((a) => (
              <li key={a.id}>
                <span className="tabular-nums text-muted-foreground">{quando(a.quando)}</span> ·{" "}
                <strong className="font-medium">{a.quem}</strong> · {a.resumo}
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}

function CartaoChip({
  chip: c,
  nome,
  aoVivo,
  consultando,
  podeEditar,
  ocupado,
  edicao,
  abrir,
  pausar,
  renomear,
  salvarJanela,
  porChip,
  alternar,
  aposentar,
}: {
  chip: ChipCentral;
  nome: string;
  aoVivo?: { status: StatusChip; detalhe: string };
  consultando: boolean;
  podeEditar: boolean;
  ocupado: boolean;
  edicao: NonNullable<Edicao>["tipo"] | null;
  abrir: (tipo: NonNullable<Edicao>["tipo"] | null) => void;
  pausar: (pausado: boolean) => void;
  renomear: (apelido: string) => void;
  salvarJanela: (janela: Janela | null) => void;
  porChip: boolean;
  alternar: (chave: "redesAgente" | "aquecimento", valor: boolean) => void;
  aposentar: (confirmacao: string) => void;
}) {
  const risco = riscoDoChip(c, aoVivo);
  const { pedir } = useReconectarChip();
  const titulo = `${nome} · final ${c.final}`;
  return (
    <li
      aria-label={titulo}
      className={cn(
        "space-y-3 rounded-xl border p-4",
        risco.nivel === "alto" ? "border-destructive/40" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{titulo}</h3>
        {aoVivo ? (
          <MimoSelo tom={ROTULO_STATUS[aoVivo.status].tom}>
            {ROTULO_STATUS[aoVivo.status].texto}
          </MimoSelo>
        ) : (
          consultando && <MimoSelo>Consultando…</MimoSelo>
        )}
        {c.pausado && <MimoSelo tom="atencao">Disparos pausados</MimoSelo>}
        {c.aquecendo && aoVivo?.status !== "desconectado" && (
          <MimoSelo tom="ativo">Aquecendo</MimoSelo>
        )}
        {porChip && !c.noAquecimento && <MimoSelo>Fora do aquecimento</MimoSelo>}
        {porChip && !c.redesAgente && <MimoSelo tom="atencao">Agente das redes desligado</MimoSelo>}
        {risco.nivel !== "baixo" && (
          <MimoSelo tom={risco.nivel === "alto" ? "erro" : "atencao"}>
            Risco {risco.nivel === "alto" ? "alto" : "médio"}
          </MimoSelo>
        )}
      </div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2 text-sm">
        {(
          [
            ["Hoje", `${c.enviadosHoje}/${c.limiteHoje || "—"}`],
            ["Na fila", c.fila],
            ["Respostas", c.respostas],
            ["SAIR", c.sair],
            ["Recusas", c.recusas],
            ["Campanhas", c.campanhas.length],
          ] as const
        ).map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded-lg bg-muted/50 px-2 py-1.5">
            <dt className="text-xs text-muted-foreground">{rotulo}</dt>
            <dd className="font-medium tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>

      {c.campanhas.length > 0 && (
        <ul aria-label={`Campanhas do ${nome}`} className="space-y-0.5 text-sm">
          {c.campanhas.map((k) => (
            <li key={k.id}>
              {k.nome} ·{" "}
              <span className={k.estado === "ativa" ? "text-success" : "text-muted-foreground"}>
                {ESTADO_CAMPANHA[k.estado]}
              </span>{" "}
              · {k.limite}/dia
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">Janela: {descreverJanela(c.janela)}</p>
      {c.respostas > 0 && (
        <p className="text-sm">
          {c.conversasEquipe > 0 ? (
            <strong className="font-medium text-[var(--warning)]">
              {c.conversasEquipe} conversa(s) esperando a equipe
              {c.esperaEquipe && `, a mais antiga ${haQuanto(c.esperaEquipe)}`}.{" "}
            </strong>
          ) : (
            <span className="text-muted-foreground">Respostas com o agente das redes. </span>
          )}
          <Link to="/mimo/carteira" hash="prospeccao" className="text-primary underline">
            Ver respostas das lojas
          </Link>
        </p>
      )}
      {aoVivo?.detalhe && aoVivo.status !== "conectado" && (
        <p className="text-sm text-destructive">{aoVivo.detalhe}</p>
      )}
      {c.ultimoErro && <p className="text-sm text-muted-foreground">Último erro: {c.ultimoErro}</p>}
      {risco.motivos.length > 0 && (
        <p className="text-sm text-muted-foreground">Sinais: {risco.motivos.join(" · ")}</p>
      )}

      {podeEditar && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={c.pausado ? "default" : "outline"}
            disabled={ocupado}
            onClick={() => pausar(!c.pausado)}
          >
            {c.pausado ? <Play /> : <Pause />}
            {c.pausado ? "Retomar disparos" : "Pausar disparos"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={ocupado}
            aria-expanded={edicao === "apelido"}
            onClick={() => abrir(edicao === "apelido" ? null : "apelido")}
          >
            Renomear
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={ocupado}
            aria-expanded={edicao === "janela"}
            onClick={() => abrir(edicao === "janela" ? null : "janela")}
          >
            Janela de envio
          </Button>
          {porChip && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={ocupado}
                onClick={() => alternar("redesAgente", !c.redesAgente)}
              >
                {c.redesAgente ? "Desligar agente das redes" : "Ligar agente das redes"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={ocupado}
                onClick={() => alternar("aquecimento", !c.noAquecimento)}
              >
                {c.noAquecimento ? "Tirar do aquecimento" : "Incluir no aquecimento"}
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => pedir(c.id)}>
            Reconectar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={ocupado}
            aria-expanded={edicao === "aposentar"}
            onClick={() => abrir(edicao === "aposentar" ? null : "aposentar")}
          >
            Aposentar
          </Button>
        </div>
      )}

      {edicao === "apelido" && (
        <FormApelido atual={c.apelido} ocupado={ocupado} salvar={renomear} />
      )}
      {edicao === "janela" && (
        <FormJanela atual={c.janela} ocupado={ocupado} salvar={salvarJanela} />
      )}
      {edicao === "aposentar" && (
        <FormAposentar final={c.final} nome={nome} ocupado={ocupado} confirmar={aposentar} />
      )}
    </li>
  );
}

function FormApelido({
  atual,
  ocupado,
  salvar,
}: {
  atual: string;
  ocupado: boolean;
  salvar: (apelido: string) => void;
}) {
  const [valor, setValor] = useState(atual);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        salvar(valor.trim());
      }}
    >
      <label className="min-w-48 flex-1 space-y-1 text-sm">
        <span className="block">Apelido (vazio = Chip N)</span>
        <input
          className={mimoCampo}
          value={valor}
          maxLength={40}
          onChange={(e) => setValor(e.target.value)}
        />
      </label>
      <Button size="sm" type="submit" disabled={ocupado || valor.trim() === atual}>
        Salvar apelido
      </Button>
    </form>
  );
}

function FormAposentar({
  final,
  nome,
  ocupado,
  confirmar,
}: {
  final: string;
  nome: string;
  ocupado: boolean;
  confirmar: (confirmacao: string) => void;
}) {
  const [valor, setValor] = useState("");
  return (
    <form
      className="space-y-2 rounded-lg border border-destructive/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valor.trim() === final) confirmar(valor.trim());
      }}
    >
      <p className="text-sm">
        Aposentar o {nome}: ele deixa de disparar e de aquecer, e as campanhas dele são pausadas. O
        histórico fica guardado e o WhatsApp não é desconectado. Para confirmar, digite{" "}
        <strong className="tabular-nums">{final}</strong>.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <input
          aria-label={`Digite ${final} para aposentar`}
          inputMode="numeric"
          className={cn(mimoCampo, "w-28")}
          value={valor}
          maxLength={4}
          onChange={(e) => setValor(e.target.value)}
        />
        <Button
          size="sm"
          type="submit"
          variant="destructive"
          disabled={ocupado || valor.trim() !== final}
        >
          Aposentar chip
        </Button>
      </div>
    </form>
  );
}
