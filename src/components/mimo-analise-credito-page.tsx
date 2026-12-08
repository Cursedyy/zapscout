import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Ban, Download, FilePlus2, Loader2, Search, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  MimoAviso,
  MimoCabecalho,
  MimoSelo,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "@/components/mimo-ui";
import { supabase } from "@/integrations/supabase/client";
import { ROTULO_PAPEL, decideAnaliseCredito, type PapelMimo } from "@/lib/mimo-acesso";
import { centavos } from "@/lib/mimo-pedido";
import { reais } from "@/lib/mimo-inadimplencia";
import {
  anularAnaliseCreditoMimo,
  atenderSolicitacaoCreditoMimo,
  baixarAnexoCreditoMimo,
  decidirAnaliseCreditoMimo,
  decidirEtapaCreditoMimo,
  historicoCreditoClienteMimo,
  listarAnalisesCreditoMimo,
  prepararAnexoCreditoMimo,
  registrarAnaliseCreditoMimo,
} from "@/lib/mimo-credito-historico.functions";
import {
  BUCKET_ANALISE_CREDITO,
  DECISOES_CREDITO,
  LIMITE_ANEXO_CREDITO_BYTES,
  RESULTADOS_ETAPA,
  ROTULO_DECISAO_CREDITO,
  documentoAnaliseSchema,
  etapaParaDecidir,
  filtrarClientes,
  formatoDocumento,
  mimeDoArquivo,
  situacaoEtapas,
  type AnaliseComEventos,
  type DecisaoCredito,
  type EventoAnalise,
} from "@/lib/mimo-credito-historico";
import { MimoCreditoPreVenda } from "@/components/mimo-credito-pre-venda";
import { EtapasAnalise, FluxoCredito } from "@/components/mimo-credito-etapas";
import {
  CHAVE_SOLICITACOES,
  PedirAnaliseCredito,
  SolicitacoesCredito,
} from "@/components/mimo-credito-solicitacoes";
import type { SolicitacaoCredito } from "@/lib/mimo-credito-solicitacoes";

const CHAVE = ["mimo-analise-credito"] as const;
const TOM_DECISAO: Record<DecisaoCredito, MimoTom> = {
  aguardando_decisao: "neutro",
  aprovado: "ativo",
  aprovado_com_condicao: "atencao",
  negado: "erro",
};
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });
const papel = (p: string) => ROTULO_PAPEL[p as PapelMimo] ?? p;
const msg = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);
const limiteOuNulo = (texto: string) => (texto.trim() ? centavos(texto) : null);
const aceitaLimite = (d: DecisaoCredito) => d === "aprovado" || d === "aprovado_com_condicao";

function SeloDecisao({ decisao, anulada }: { decisao: DecisaoCredito; anulada?: boolean }) {
  if (anulada) return <MimoSelo tom="neutro">Anulada</MimoSelo>;
  return <MimoSelo tom={TOM_DECISAO[decisao]}>{ROTULO_DECISAO_CREDITO[decisao]}</MimoSelo>;
}

/** Campos de decisão: decisão, limite (só aprovado) e condição/observação. */
function CamposDecisao(p: {
  /** Decisões oferecidas (etapas não têm "aguardando decisão"). */
  opcoes?: readonly DecisaoCredito[];
  /** Falso quando o limite não vale nesta decisão (etapa que não é a última). */
  aceitaLimite?: boolean;
  decisao: DecisaoCredito;
  limite: string;
  condicao: string;
  onDecisao: (d: DecisaoCredito) => void;
  onLimite: (v: string) => void;
  onCondicao: (v: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">
        Decisão
        <select
          className={mimoCampo}
          value={p.decisao}
          onChange={(e) => p.onDecisao(e.target.value as DecisaoCredito)}
        >
          {(p.opcoes ?? DECISOES_CREDITO).map((d) => (
            <option key={d} value={d}>
              {ROTULO_DECISAO_CREDITO[d]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {p.aceitaLimite === false
          ? "Limite (definido na última etapa)"
          : "Limite liberado (R$, opcional)"}
        <Input
          inputMode="decimal"
          placeholder="Ex.: 5.000,00"
          value={p.limite}
          disabled={p.aceitaLimite === false || !aceitaLimite(p.decisao)}
          onChange={(e) => p.onLimite(e.target.value)}
        />
      </label>
      <label className="grid gap-1 text-sm sm:col-span-2">
        {p.decisao === "aprovado_com_condicao"
          ? "Condição (obrigatória)"
          : "Condição ou observação da decisão (opcional)"}
        <Textarea
          rows={2}
          maxLength={2000}
          value={p.condicao}
          onChange={(e) => p.onCondicao(e.target.value)}
        />
      </label>
    </div>
  );
}

export function NovaAnalise({
  podeDecidir: podeDecidirPapel,
  etapasFluxo,
  documentoInicial,
  nomeInicial,
  arquivoInicial,
  observacaoInicial,
  onRegistrada,
  onCancelar,
}: {
  podeDecidir: boolean;
  /** Etapas vigentes: a análise nasce aguardando e segue por elas. */
  etapasFluxo?: string[] | null;
  documentoInicial: string;
  nomeInicial: string;
  arquivoInicial?: File;
  observacaoInicial?: string;
  onRegistrada: (documento: string, id: string) => void;
  onCancelar: () => void;
}) {
  const client = useQueryClient();
  const podeDecidir = podeDecidirPapel && !etapasFluxo?.length;
  const preparar = useServerFn(prepararAnexoCreditoMimo);
  const registrar = useServerFn(registrarAnaliseCreditoMimo);
  const [documento, setDocumento] = useState(
    documentoInicial ? formatoDocumento(documentoInicial) : "",
  );
  const [nome, setNome] = useState(nomeInicial);
  const [arquivo, setArquivo] = useState<File | null>(arquivoInicial ?? null);
  const [observacao, setObservacao] = useState(observacaoInicial ?? "");
  const [decisao, setDecisao] = useState<DecisaoCredito>("aguardando_decisao");
  const [limite, setLimite] = useState("");
  const [condicao, setCondicao] = useState("");
  const envio = useMutation({
    mutationFn: async () => {
      const doc = documentoAnaliseSchema.safeParse(documento);
      if (!doc.success) throw Error(doc.error.issues[0]?.message ?? "CNPJ/CPF inválido.");
      if (!nome.trim()) throw Error("Informe o nome ou a razão social do cliente.");
      if (!arquivo) throw Error("Escolha o arquivo da consulta (PDF, JPG ou PNG).");
      const mime = mimeDoArquivo(arquivo.name, arquivo.type);
      if (!mime) throw Error("Envie a consulta em PDF, JPG, JPEG ou PNG.");
      if (arquivo.size < 8 || arquivo.size > LIMITE_ANEXO_CREDITO_BYTES)
        throw Error("O arquivo precisa ter até 10 MB.");
      const lim = podeDecidir && aceitaLimite(decisao) ? limiteOuNulo(limite) : null;
      const p = await preparar({ data: { documento: doc.data, mime, tamanho: arquivo.size } });
      const up = await supabase.storage
        .from(BUCKET_ANALISE_CREDITO)
        .uploadToSignedUrl(p.path, p.token, arquivo, { contentType: mime });
      if (up.error) throw Error("Não foi possível enviar o arquivo. Tente novamente.");
      await registrar({
        data: {
          id: p.id,
          documento: doc.data,
          clienteNome: nome,
          arquivoNome: arquivo.name.slice(-160),
          mime,
          tamanho: arquivo.size,
          observacao,
          decisao: podeDecidir ? decisao : "aguardando_decisao",
          limite: lim,
          condicao: podeDecidir ? condicao : null,
        },
      });
      return { doc: doc.data, id: p.id };
    },
    onSuccess: ({ doc, id }) => {
      void client.invalidateQueries({ queryKey: CHAVE });
      onRegistrada(doc, id);
    },
  });
  return (
    <form
      className={cn(mimoCartao, "space-y-4")}
      aria-labelledby="nova-analise-titulo"
      onSubmit={(e) => {
        e.preventDefault();
        envio.mutate();
      }}
    >
      <h2 id="nova-analise-titulo" className="text-lg">
        Anexar análise de crédito
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          CNPJ ou CPF do cliente
          <Input
            inputMode="numeric"
            autoComplete="off"
            placeholder="00.000.000/0000-00"
            value={documento}
            onChange={(e) => setDocumento(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Nome ou razão social
          <Input maxLength={160} value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          Arquivo da consulta (PDF, JPG ou PNG, até 10 MB)
          {arquivoInicial && arquivo === arquivoInicial && (
            <span className="text-xs text-muted-foreground">
              PDF da consulta antes da venda já anexado ({arquivoInicial.name}). Escolha outro
              arquivo só se quiser trocar.
            </span>
          )}
          <Input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          Observação de quem anexa (opcional)
          <Textarea
            rows={2}
            maxLength={2000}
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
          />
        </label>
      </div>
      {podeDecidir ? (
        <CamposDecisao
          decisao={decisao}
          limite={limite}
          condicao={condicao}
          onDecisao={setDecisao}
          onLimite={setLimite}
          onCondicao={setCondicao}
        />
      ) : etapasFluxo?.length ? (
        <MimoAviso>
          A análise fica <strong>aguardando decisão</strong> e segue as etapas de aprovação:{" "}
          <strong>{etapasFluxo.join(" → ")}</strong>. Cada aprovador decide na sua vez.
        </MimoAviso>
      ) : (
        <MimoAviso>
          A análise fica <strong>aguardando decisão</strong>. Administração, gestão ou
          administrativo registram a decisão e o limite depois.
        </MimoAviso>
      )}
      {envio.isError && (
        <MimoAviso tom="erro" role="alert">
          {msg(envio.error, "Não foi possível registrar a análise.")}
        </MimoAviso>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={envio.isPending}>
          {envio.isPending ? (
            <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
          ) : (
            <FilePlus2 aria-hidden="true" />
          )}
          Registrar análise
        </Button>
        <Button type="button" variant="outline" onClick={onCancelar} disabled={envio.isPending}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function Evento({ e, etapa }: { e: EventoAnalise; etapa?: string }) {
  const quem = `${e.ator_nome} (${papel(e.ator_papel)})`;
  if (e.etapa !== null && e.etapa_resultado)
    return (
      <li className="border-l-2 border-border pl-3">
        <p className="text-xs text-muted-foreground">{dataHora(e.criado_em)}</p>
        <p>
          Etapa {e.etapa}
          {etapa ? ` (${etapa})` : ""} por {quem}:{" "}
          <strong>{ROTULO_DECISAO_CREDITO[e.etapa_resultado]}</strong>
          {e.limite_centavos !== null && ` · limite ${reais(e.limite_centavos)}`}
          {e.condicao && ` · ${e.condicao}`}
        </p>
      </li>
    );
  return (
    <li className="border-l-2 border-border pl-3">
      <p className="text-xs text-muted-foreground">{dataHora(e.criado_em)}</p>
      {e.tipo === "anulacao" ? (
        <p>
          <strong>Anulada</strong> por {quem}: {e.motivo}
        </p>
      ) : (
        <p>
          {e.tipo === "registro" ? "Anexada" : "Decisão"} por {quem}:{" "}
          <strong>{ROTULO_DECISAO_CREDITO[e.decisao ?? "aguardando_decisao"]}</strong>
          {e.limite_centavos !== null && ` · limite ${reais(e.limite_centavos)}`}
          {e.condicao && ` · ${e.condicao}`}
        </p>
      )}
    </li>
  );
}

function AcoesAnalise({
  a,
  documento,
  usuarioId,
}: {
  a: AnaliseComEventos;
  documento: string;
  usuarioId?: string;
}) {
  const client = useQueryClient();
  const decidir = useServerFn(decidirAnaliseCreditoMimo);
  const decidirEtapa = useServerFn(decidirEtapaCreditoMimo);
  const porEtapas = !!a.etapas?.length;
  const situacao = situacaoEtapas(a.etapas, a.eventos);
  const etapa = porEtapas ? etapaParaDecidir(a.etapas, situacao, usuarioId ?? "") : null;
  const ultimaEtapa = etapa !== null && etapa === a.etapas?.length;
  const nomeEtapa = etapa !== null ? a.etapas?.[etapa - 1]?.nome : undefined;
  const anular = useServerFn(anularAnaliseCreditoMimo);
  const [modo, setModo] = useState<"nada" | "decidir" | "anular">("nada");
  const [decisao, setDecisao] = useState<DecisaoCredito>(
    porEtapas || a.decisao === "aguardando_decisao" ? "aprovado" : a.decisao,
  );
  const [limite, setLimite] = useState("");
  const [condicao, setCondicao] = useState("");
  const [motivo, setMotivo] = useState("");
  const atualizar = () => client.invalidateQueries({ queryKey: [...CHAVE] });
  const acao = useMutation({
    mutationFn: async () => {
      if (modo === "decidir" && etapa !== null)
        await decidirEtapa({
          data: {
            id: a.id,
            versao: a.versao,
            etapa,
            resultado: decisao === "aguardando_decisao" ? "aprovado" : decisao,
            limite: ultimaEtapa && aceitaLimite(decisao) ? limiteOuNulo(limite) : null,
            condicao,
          },
        });
      else if (modo === "decidir")
        await decidir({
          data: {
            id: a.id,
            versao: a.versao,
            decisao,
            limite: aceitaLimite(decisao) ? limiteOuNulo(limite) : null,
            condicao,
          },
        });
      else await anular({ data: { id: a.id, versao: a.versao, motivo } });
    },
    onSuccess: () => {
      setModo("nada");
      void atualizar();
    },
    onError: () => void client.invalidateQueries({ queryKey: [...CHAVE, documento] }),
  });
  if (modo === "nada")
    return (
      <div className="flex flex-wrap gap-2">
        {porEtapas ? (
          etapa !== null && (
            <Button size="sm" onClick={() => setModo("decidir")}>
              <ShieldCheck aria-hidden="true" /> Decidir etapa {etapa} ({nomeEtapa})
            </Button>
          )
        ) : (
          <Button size="sm" onClick={() => setModo("decidir")}>
            <ShieldCheck aria-hidden="true" />{" "}
            {a.decisao === "aguardando_decisao" ? "Registrar decisão" : "Nova decisão"}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setModo("anular")}>
          <Ban aria-hidden="true" /> Anular
        </Button>
      </div>
    );
  return (
    <form
      className="space-y-3 rounded-xl bg-muted/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        acao.mutate();
      }}
    >
      {modo === "decidir" ? (
        <CamposDecisao
          opcoes={porEtapas ? RESULTADOS_ETAPA : undefined}
          aceitaLimite={porEtapas ? ultimaEtapa : undefined}
          decisao={decisao}
          limite={limite}
          condicao={condicao}
          onDecisao={setDecisao}
          onLimite={setLimite}
          onCondicao={setCondicao}
        />
      ) : (
        <label className="grid gap-1 text-sm">
          Motivo da anulação (fica no histórico; a análise não é apagada)
          <Textarea
            rows={2}
            maxLength={500}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </label>
      )}
      {acao.isError && (
        <MimoAviso tom="erro" role="alert">
          {msg(acao.error, "Não foi possível salvar.")}
        </MimoAviso>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={acao.isPending}
          variant={modo === "anular" ? "destructive" : "default"}
        >
          {acao.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
          {modo === "decidir" ? "Salvar decisão" : "Anular análise"}
        </Button>
        <Button size="sm" type="button" variant="outline" onClick={() => setModo("nada")}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function CartaoAnalise({
  a,
  podeDecidir,
  documento,
  usuarioId,
}: {
  a: AnaliseComEventos;
  podeDecidir: boolean;
  documento: string;
  /** Quem vê: decide a etapa se for aprovador dela. */
  usuarioId?: string;
}) {
  const baixar = useServerFn(baixarAnexoCreditoMimo);
  const download = useMutation({
    mutationFn: () => baixar({ data: { id: a.id } }),
    onSuccess: ({ url }) => {
      const link = document.createElement("a");
      link.href = url;
      link.rel = "noopener";
      link.click();
    },
  });
  const anulada = !!a.anulada_em;
  const etapas = situacaoEtapas(a.etapas, a.eventos);
  const parada =
    !anulada && a.decisao === "aguardando_decisao" ? etapas.find((s) => s.atual) : undefined;
  return (
    <article className={cn(mimoCartao, "space-y-3", anulada && "opacity-75")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SeloDecisao decisao={a.decisao} anulada={anulada} />
          {parada && (
            <span className="text-sm font-medium">
              Parada em {parada.nome} ({parada.aprovadores.join(", ")})
            </span>
          )}
          <span className="text-sm text-muted-foreground">
            Anexada em {dataHora(a.registrado_em)}
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={download.isPending}
          onClick={() => download.mutate()}
        >
          {download.isPending ? (
            <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
          ) : (
            <Download aria-hidden="true" />
          )}
          <span className="max-w-48 truncate">{a.arquivo_nome}</span>
        </Button>
      </div>
      {download.isError && (
        <MimoAviso tom="erro" role="alert">
          {msg(download.error, "Não foi possível abrir o arquivo.")}
        </MimoAviso>
      )}
      <EtapasAnalise etapas={etapas} anulada={anulada} />
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Registrada por</dt>
          <dd>{a.registrado_por_nome}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">
            {etapas.length ? "Decisão final por" : "Decidida por"}
          </dt>
          <dd>
            {a.decidido_por_nome
              ? `${a.decidido_por_nome} em ${dataHora(a.decidido_em ?? "")}`
              : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Limite liberado</dt>
          <dd>{a.limite_centavos === null ? "—" : reais(a.limite_centavos)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Condição</dt>
          <dd className="whitespace-pre-wrap">{a.condicao ?? "—"}</dd>
        </div>
        {a.observacao && (
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Observação de quem anexou</dt>
            <dd className="whitespace-pre-wrap">{a.observacao}</dd>
          </div>
        )}
      </dl>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">
          Linha do tempo ({a.eventos.length})
        </summary>
        <ol className="mt-2 space-y-2">
          {a.eventos.map((e) => (
            <Evento
              key={e.versao}
              e={e}
              etapa={e.etapa !== null ? a.etapas?.[e.etapa - 1]?.nome : undefined}
            />
          ))}
        </ol>
      </details>
      {podeDecidir && !anulada && (
        <AcoesAnalise a={a} documento={documento} usuarioId={usuarioId} />
      )}
    </article>
  );
}

function HistoricoCliente({
  documento,
  onVoltar,
  onNova,
}: {
  documento: string;
  onVoltar: () => void;
  onNova: (nome: string) => void;
}) {
  const carregar = useServerFn(historicoCreditoClienteMimo);
  const q = useQuery({
    queryKey: [...CHAVE, documento],
    queryFn: () => carregar({ data: { documento } }),
  });
  const d = q.data;
  const nome = d && !d.pendente ? (d.analises[0]?.cliente_nome ?? "") : "";
  return (
    <section className="space-y-4" aria-labelledby="historico-titulo">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Button variant="ghost" size="sm" onClick={onVoltar}>
            <ArrowLeft aria-hidden="true" /> Todos os clientes
          </Button>
          <h2 id="historico-titulo" className="mt-1 text-lg">
            {nome || "Cliente"}{" "}
            <span className="text-sm text-muted-foreground">{formatoDocumento(documento)}</span>
          </h2>
        </div>
        <Button onClick={() => onNova(nome)}>
          <FilePlus2 aria-hidden="true" /> Anexar análise deste cliente
        </Button>
      </div>
      {q.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Carregando
          histórico…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {msg(q.error, "Não foi possível carregar o histórico.")}
        </MimoAviso>
      ) : d?.pendente ? (
        <MimoAviso tom="atencao">{d.mensagem}</MimoAviso>
      ) : d && d.analises.length === 0 ? (
        <MimoAviso>Nenhuma análise de crédito anexada para este CNPJ/CPF.</MimoAviso>
      ) : d ? (
        d.analises.map((a) => (
          <CartaoAnalise
            key={a.id}
            a={a}
            podeDecidir={d.podeDecidir}
            documento={documento}
            usuarioId={d.usuarioId}
          />
        ))
      ) : null}
    </section>
  );
}

/**
 * Vendedor só pede a análise (nome, contato e valor); o financeiro vê os pedidos, consulta, valida
 * e decide, com o histórico por CNPJ/CPF.
 */
export function MimoAnaliseCreditoPage({
  papel: papelAtual,
  ...props
}: {
  papel: string;
  documento?: string;
  onDocumento: (documento: string | undefined) => void;
}) {
  if (decideAnaliseCredito(papelAtual)) return <AnaliseFinanceiro {...props} />;
  return (
    <section className="mx-auto max-w-5xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa="Comercial"
        titulo="Análise de crédito"
        icon={ShieldCheck}
        descricao="Informe o nome, o contato e o valor do pedido. O financeiro faz a consulta, confere os dados e responde aqui."
      />
      <PedirAnaliseCredito />
      <SolicitacoesCredito financeiro={false} />
    </section>
  );
}

/** Histórico de análises de crédito por CNPJ/CPF (anexos + decisões append-only). */
function AnaliseFinanceiro({
  documento,
  onDocumento,
}: {
  documento?: string;
  onDocumento: (documento: string | undefined) => void;
}) {
  const listar = useServerFn(listarAnalisesCreditoMimo);
  const q = useQuery({ queryKey: CHAVE, queryFn: () => listar() });
  const [busca, setBusca] = useState("");
  const [nova, setNova] = useState<{
    documento: string;
    nome: string;
    arquivo?: File;
    observacao?: string;
  } | null>(null);
  const [pedindo, setPedindo] = useState(false);
  const client = useQueryClient();
  const atender = useServerFn(atenderSolicitacaoCreditoMimo);
  /** Pedido do vendedor que a próxima análise registrada vai responder. */
  const [emAnalise, setEmAnalise] = useState<SolicitacaoCredito | null>(null);
  const vinculo = useMutation({
    mutationFn: (v: { id: string; analiseId: string }) => atender({ data: v }),
    onSettled: () => void client.invalidateQueries({ queryKey: CHAVE_SOLICITACOES }),
  });
  const d = q.data;
  const clientes = d && !d.pendente ? filtrarClientes(d.clientes, busca) : [];
  return (
    <section className="mx-auto max-w-5xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa="Financeiro"
        titulo="Análise de crédito"
        icon={ShieldCheck}
        descricao="Consulte o cliente antes de vender (Receita Federal, Omie, pedidos do painel e birô de crédito) e guarde no histórico por CNPJ/CPF as consultas e as decisões. Nada é apagado: uma nova decisão entra na linha do tempo e uma análise errada é anulada com motivo."
      >
        {d && !d.pendente && !nova && (
          <Button onClick={() => setNova({ documento: documento ?? "", nome: "" })}>
            <FilePlus2 aria-hidden="true" /> Anexar análise
          </Button>
        )}
      </MimoCabecalho>
      {q.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Carregando…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {msg(q.error, "Não foi possível carregar as análises de crédito.")}
        </MimoAviso>
      ) : d?.pendente ? (
        <MimoAviso tom="atencao">{d.mensagem}</MimoAviso>
      ) : d ? (
        <>
          {nova && (
            <NovaAnalise
              key={`${nova.documento}-${nova.nome}`}
              podeDecidir={d.podeDecidir}
              etapasFluxo={d.etapasFluxo}
              documentoInicial={nova.documento}
              nomeInicial={nova.nome}
              arquivoInicial={nova.arquivo}
              observacaoInicial={nova.observacao}
              onCancelar={() => setNova(null)}
              onRegistrada={(doc, analiseId) => {
                if (emAnalise) vinculo.mutate({ id: emAnalise.id, analiseId });
                setEmAnalise(null);
                setNova(null);
                onDocumento(doc);
              }}
            />
          )}
          {vinculo.isError && (
            <MimoAviso tom="erro" role="alert">
              A análise foi registrada, mas o pedido do vendedor não foi atualizado:{" "}
              {msg(vinculo.error, "tente de novo.")}
            </MimoAviso>
          )}
          {emAnalise && (
            <MimoAviso tom="atencao">
              <p>
                Analisando o pedido de <strong>{emAnalise.cliente_nome}</strong> (
                {emAnalise.contato}, {reais(emAnalise.valor_centavos)}). Consulte o CNPJ abaixo ou
                anexe a análise: a próxima análise registrada responde este pedido.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {!nova && (
                  <Button
                    size="sm"
                    onClick={() =>
                      setNova({ documento: documento ?? "", nome: emAnalise.cliente_nome })
                    }
                  >
                    Anexar análise
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setEmAnalise(null)}>
                  Parar
                </Button>
              </div>
            </MimoAviso>
          )}
          {!documento && !nova && (
            <Button variant="outline" onClick={() => setPedindo((v) => !v)}>
              {pedindo ? "Fechar pedido de análise" : "Novo pedido de análise (nome, contato e valor)"}
            </Button>
          )}
          {!documento && !nova && pedindo && <PedirAnaliseCredito />}
          {!documento && !nova && (
            <SolicitacoesCredito
              financeiro
              onAnalisar={(s) => {
                setEmAnalise(s);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}
          {!documento && !nova && <FluxoCredito />}
          {!documento && (
            <MimoCreditoPreVenda
              onHistorico={(doc) => onDocumento(doc)}
              onSalvar={(n) => {
                setNova(n);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}
          {documento ? (
            <HistoricoCliente
              documento={documento}
              onVoltar={() => onDocumento(undefined)}
              onNova={(nome) => setNova({ documento, nome })}
            />
          ) : (
            <section className={cn(mimoCartao, "space-y-4")} aria-labelledby="clientes-titulo">
              <h2 id="clientes-titulo" className="text-lg">
                Clientes com análise
              </h2>
              <label className="flex max-w-md items-center gap-2 text-sm">
                <Search aria-hidden="true" className="size-4 text-muted-foreground" />
                <span className="sr-only">Buscar por CNPJ/CPF ou nome</span>
                <Input
                  placeholder="Buscar por CNPJ/CPF ou nome"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </label>
              {clientes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {d.clientes.length === 0
                    ? "Nenhuma análise anexada ainda."
                    : "Nenhum cliente encontrado."}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {clientes.map((c) => (
                    <li key={c.documento}>
                      <button
                        type="button"
                        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => onDocumento(c.documento)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{c.nome}</span>
                          <span className="text-xs text-muted-foreground">
                            {formatoDocumento(c.documento)} · {c.analises} análise
                            {c.analises === 1 ? "" : "s"} · última em {dataHora(c.ultimaAnaliseEm)}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          {c.ultima?.decisao === "aguardando_decisao" && c.ultima.paradaEm && (
                            <span className="text-xs text-muted-foreground">
                              Parada em {c.ultima.paradaEm}
                            </span>
                          )}
                          {c.ultima?.limite_centavos != null && (
                            <span className="text-sm tabular-nums">
                              {reais(c.ultima.limite_centavos)}
                            </span>
                          )}
                          {c.ultima ? (
                            <SeloDecisao decisao={c.ultima.decisao} />
                          ) : (
                            <SeloDecisao decisao="aguardando_decisao" anulada />
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      ) : null}
    </section>
  );
}
