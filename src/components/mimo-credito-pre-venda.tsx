import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileDown,
  History,
  Info,
  Loader2,
  Search,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoSelo, mimoCartao, type MimoTom } from "@/components/mimo-ui";
import { centavos } from "@/lib/mimo-pedido";
import { reais } from "@/lib/mimo-inadimplencia";
import { mascararDocumento } from "@/lib/mimo-credito";
import { documentoAnaliseSchema } from "@/lib/mimo-credito-historico";
import {
  PRECO_DOSSIE_BIRO,
  ROTULO_NIVEL_RISCO,
  consultasManuais,
  raizFormatada,
  type DossieBiro,
  type FonteConsulta,
  type NivelRisco,
  type NivelSinal,
} from "@/lib/mimo-credito-fontes";
import { consultarPreVendaMimo, type ResultadoPreVenda } from "@/lib/mimo-credito-fontes.functions";
import { ROTULO_SISTEMA_PGFN, referenciaLegivel } from "@/lib/mimo-pgfn-dados";

const TOM_NIVEL: Record<NivelRisco, MimoTom> = { baixo: "ativo", atencao: "atencao", alto: "erro" };
const ICONE_SINAL: Record<NivelSinal, { icone: typeof Info; classe: string; rotulo: string }> = {
  alto: { icone: ShieldAlert, classe: "text-destructive", rotulo: "Risco alto" },
  atencao: { icone: AlertTriangle, classe: "text-[var(--warning)]", rotulo: "Atenção" },
  ok: { icone: CheckCircle2, classe: "text-success", rotulo: "OK" },
  info: { icone: Info, classe: "text-muted-foreground", rotulo: "Informação" },
};
const dataBr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const simNao = (v: boolean | null) => (v === null ? "—" : v ? "Sim" : "Não");
const ROTULO_STATUS: Record<string, string> = {
  aguardando_pagamento: "Aguardando pagamento",
  confirmado: "Confirmado",
  faturado: "Faturado",
  enviado: "Enviado",
  entregue: "Entregue",
  cancelado: "Cancelado",
};

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function CartaoFonte({
  titulo,
  fonte,
  children,
}: {
  titulo: string;
  fonte: FonteConsulta<unknown> | null;
  children?: ReactNode;
}) {
  return (
    <section className={cn(mimoCartao, "space-y-3")} aria-label={titulo}>
      <h3 className="text-base font-medium">{titulo}</h3>
      {fonte && fonte.estado !== "ok" ? (
        <MimoAviso tom={fonte.estado === "erro" ? "erro" : "atencao"}>
          Não consultado: {fonte.motivo}
        </MimoAviso>
      ) : (
        children
      )}
    </section>
  );
}

/** Birô de crédito (consulta paga): botão com confirmação, resultado ou aviso. */
function CartaoBiro({
  r,
  consultando,
  erro,
  onConsultar,
}: {
  r: ResultadoPreVenda;
  consultando: boolean;
  erro: string;
  onConsultar: () => void;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const preco = reais(PRECO_DOSSIE_BIRO);
  const b: FonteConsulta<DossieBiro> | null = r.biro;
  return (
    <section className={cn(mimoCartao, "space-y-3 lg:col-span-2")} aria-label="Birô de crédito">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-medium">Birô de crédito (score, negativações e protestos)</h3>
        <span className="text-xs text-muted-foreground">Direct Data · QUOD</span>
      </div>
      {b?.estado === "ok" ? (
        <>
          <dl className="grid gap-2 text-sm sm:grid-cols-4">
            <Campo rotulo="Score (0 a 1000)">
              <span className="font-display text-2xl tabular-nums">{b.dados.score ?? "—"}</span>
            </Campo>
            <div className="sm:col-span-3">
              <Campo rotulo="Faixa">{b.dados.faixaScore || "—"}</Campo>
            </div>
            <Campo rotulo="Negativações">{b.dados.negativacoes.length || "Nada consta"}</Campo>
            <Campo rotulo="Protestos">
              {b.dados.protestos.quantidade
                ? `${b.dados.protestos.quantidade}${b.dados.protestos.valor ? ` · ${reais(b.dados.protestos.valor)}` : ""}`
                : "Nada consta"}
            </Campo>
            <Campo rotulo="Cheques sem fundo">{b.dados.chequesSemFundo || "Nada consta"}</Campo>
            <Campo rotulo="Ações / falência">
              {b.dados.acoesJudiciais} / {b.dados.recuperacaoFalencia}
            </Campo>
          </dl>
          {b.dados.motivosScore.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Motivos do score: {b.dados.motivosScore.join("; ")}
            </p>
          )}
          {b.dados.negativacoes.length > 0 && (
            <ul className="divide-y divide-border text-sm">
              {b.dados.negativacoes.map((n, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    {n.credor}
                    {n.motivo && <span className="text-muted-foreground"> · {n.motivo}</span>}
                  </span>
                  <span className="tabular-nums">
                    {n.valor === null ? "—" : reais(n.valor)} · {dataBr(n.data)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {b.dados.protestos.cartorios.length > 0 && (
            <ul className="space-y-1 text-sm">
              {b.dados.protestos.cartorios.map((c, i) => (
                <li key={i}>
                  {c.cartorio}
                  {c.cidade && ` (${c.cidade})`}
                  {c.quantidade !== null && ` · ${c.quantidade} protesto(s)`}
                  {c.valor !== null && ` · ${reais(c.valor)}`}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          {b && (
            <MimoAviso tom={b.estado === "erro" ? "erro" : "atencao"}>
              Não consultado: {b.motivo}
            </MimoAviso>
          )}
          {erro && (
            <MimoAviso tom="erro" role="alert">
              {erro}
            </MimoAviso>
          )}
          {!r.podeConsultarBiro ? (
            <p className="text-sm text-muted-foreground">
              Score, negativações e protestos são consultados pela administração, gestão ou
              administrativo (consulta paga).
            </p>
          ) : !r.biroConfigurado ? (
            <p className="text-sm text-muted-foreground">
              Para ver score, negativações e protestos, cadastre o token da Direct Data no Lovable
              (segredo <code>MIMO_DIRECTD_TOKEN</code>) e publique.
            </p>
          ) : confirmar ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">
                A consulta custa <strong>{preco}</strong> dos créditos da Direct Data. Confirmar?
              </p>
              <Button
                size="sm"
                disabled={consultando}
                onClick={() => {
                  setConfirmar(false);
                  onConsultar();
                }}
              >
                Confirmar consulta paga
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmar(false)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <Button size="sm" disabled={consultando} onClick={() => setConfirmar(true)}>
              {consultando ? (
                <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
              ) : (
                <Search aria-hidden="true" />
              )}
              {consultando ? "Consultando birô…" : `Consultar birô · ${preco}`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

function Resultado({
  r,
  onSalvar,
  onHistorico,
  salvando,
  biro,
}: {
  r: ResultadoPreVenda;
  onSalvar: () => void;
  onHistorico: () => void;
  salvando: boolean;
  biro: { consultando: boolean; erro: string; onConsultar: () => void };
}) {
  const p = r.parecer;
  const empresa = r.receita?.estado === "ok" ? r.receita.dados : null;
  return (
    <div className="space-y-4" aria-live="polite">
      <section
        className={cn(
          mimoCartao,
          "space-y-4 border-2",
          p.nivel === "alto"
            ? "border-destructive/50"
            : p.nivel === "atencao"
              ? "border-[var(--warning)]/50"
              : "border-success/50",
        )}
        aria-labelledby="parecer-titulo"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Parecer automático · {mascararDocumento(r.documento)}
              {empresa ? ` · ${empresa.nomeFantasia || empresa.razaoSocial}` : ""}
            </p>
            <h3 id="parecer-titulo" className="mt-1 text-xl">
              {p.recomendacao.titulo}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">{p.recomendacao.texto}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <MimoSelo tom={TOM_NIVEL[p.nivel]}>{ROTULO_NIVEL_RISCO[p.nivel]}</MimoSelo>
            {p.primeiraCompra !== null && (
              <MimoSelo tom="neutro">
                {p.primeiraCompra ? "Primeira compra" : "Já é cliente"}
              </MimoSelo>
            )}
          </div>
        </div>
        <ul className="space-y-2 text-sm">
          {p.sinais.map((s, i) => {
            const ic = ICONE_SINAL[s.nivel];
            const Icone = ic.icone;
            return (
              <li key={i} className="flex gap-2">
                <Icone aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", ic.classe)} />
                <span>
                  <span className="sr-only">{ic.rotulo}: </span>
                  <strong className="font-medium">{s.fonte}:</strong> {s.texto}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-foreground">Informativo: não bloqueia pedido.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onSalvar} disabled={salvando}>
            {salvando ? (
              <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
            ) : (
              <FileDown aria-hidden="true" />
            )}
            Salvar no histórico (PDF)
          </Button>
          <Button variant="outline" onClick={onHistorico}>
            <History aria-hidden="true" /> Histórico deste cliente
          </Button>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <CartaoBiro r={r} {...biro} />
        {r.receita && (
          <CartaoFonte titulo="Receita Federal" fonte={r.receita}>
            {empresa && (
              <>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Campo rotulo="Razão social">{empresa.razaoSocial}</Campo>
                  </div>
                  <Campo rotulo="Nome fantasia">{empresa.nomeFantasia || "—"}</Campo>
                  <Campo rotulo="Situação">
                    <MimoSelo tom={empresa.ativa ? "ativo" : "erro"}>{empresa.situacao}</MimoSelo>
                  </Campo>
                  <Campo rotulo="Abertura">{dataBr(empresa.abertura)}</Campo>
                  <Campo rotulo="Capital social">
                    {empresa.capitalSocial === null ? "—" : reais(empresa.capitalSocial)}
                  </Campo>
                  <Campo rotulo="Porte">{empresa.porte || "—"}</Campo>
                  <Campo rotulo="Simples / MEI">
                    {simNao(empresa.simples)} / {simNao(empresa.mei)}
                  </Campo>
                  <div className="sm:col-span-2">
                    <Campo rotulo="Atividade principal">
                      {empresa.atividadePrincipal
                        ? `${empresa.atividadePrincipal.codigo} · ${empresa.atividadePrincipal.descricao}`
                        : "—"}
                    </Campo>
                  </div>
                  <div className="sm:col-span-2">
                    <Campo rotulo="Endereço do CNPJ">
                      {[
                        empresa.endereco.logradouro,
                        empresa.endereco.numero,
                        empresa.endereco.complemento,
                        empresa.endereco.bairro,
                      ]
                        .filter(Boolean)
                        .join(", ")}{" "}
                      — {empresa.endereco.municipio}/{empresa.endereco.uf} · CEP{" "}
                      {empresa.endereco.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}
                    </Campo>
                  </div>
                  <Campo rotulo="Telefone">{empresa.telefone || "—"}</Campo>
                  <Campo rotulo="E-mail">{empresa.email || "—"}</Campo>
                </dl>
                {empresa.atividadesSecundarias.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">
                      Atividades secundárias ({empresa.atividadesSecundarias.length})
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {empresa.atividadesSecundarias.map((a) => (
                        <li key={a.codigo}>
                          {a.codigo} · {a.descricao}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <details className="text-sm" open={empresa.socios.length <= 4}>
                  <summary className="cursor-pointer text-muted-foreground">
                    Sócios e administradores ({empresa.socios.length})
                  </summary>
                  {empresa.socios.length === 0 ? (
                    <p className="mt-2 text-muted-foreground">Nenhum sócio informado.</p>
                  ) : (
                    <ul className="mt-2 space-y-1">
                      {empresa.socios.map((s, i) => (
                        <li key={i}>
                          {s.nome} · {s.qualificacao}
                          {s.desde && ` · desde ${dataBr(s.desde)}`}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
                <p className="text-xs text-muted-foreground">Fonte: {empresa.fonte}.</p>
              </>
            )}
          </CartaoFonte>
        )}

        {r.pgfn && (
          <CartaoFonte titulo="Dívida ativa da União (PGFN)" fonte={r.pgfn}>
            {r.pgfn.estado === "ok" &&
              (() => {
                const { divida, raiz, referencia } = r.pgfn.dados;
                const base = `Dados abertos da PGFN de ${referenciaLegivel(referencia)} (atualizados a cada trimestre), pela raiz ${raizFormatada(raiz)}: matriz e filiais.`;
                if (!divida)
                  return (
                    <>
                      <p className="text-sm">Nada inscrito na dívida ativa da União.</p>
                      <p className="text-xs text-muted-foreground">{base}</p>
                    </>
                  );
                return (
                  <>
                    <dl className="grid gap-2 text-sm sm:grid-cols-2">
                      <Campo rotulo="Em cobrança">
                        {divida.cobranca.inscricoes
                          ? `${divida.cobranca.inscricoes} · ${reais(divida.cobranca.valor)}`
                          : "Nenhuma"}
                      </Campo>
                      <Campo rotulo="Parceladas, garantidas ou suspensas">
                        {divida.negociada.inscricoes
                          ? `${divida.negociada.inscricoes} · ${reais(divida.negociada.valor)}`
                          : "Nenhuma"}
                      </Campo>
                      <Campo rotulo="Ajuizadas">{divida.ajuizadas}</Campo>
                      <Campo rotulo="Inscrição mais antiga">{dataBr(divida.desde)}</Campo>
                      <Campo rotulo="Tipos">
                        {divida.sistemas.map((s) => ROTULO_SISTEMA_PGFN[s]).join(", ") || "—"}
                      </Campo>
                    </dl>
                    <p className="text-xs text-muted-foreground">{base}</p>
                  </>
                );
              })()}
          </CartaoFonte>
        )}

        {r.omie && (
          <CartaoFonte titulo="Omie" fonte={r.omie}>
            {r.omie.estado === "ok" &&
              (!r.omie.dados.encontrado ? (
                <p className="text-sm">
                  Não é cliente no Omie (nenhum cadastro com este documento).
                </p>
              ) : (
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <Campo rotulo="Cliente">{r.omie.dados.resultado.nome}</Campo>
                  <Campo rotulo="Limite de crédito">
                    {r.omie.dados.resultado.limite === null
                      ? "Sem limite cadastrado"
                      : reais(r.omie.dados.resultado.limite)}
                  </Campo>
                  <Campo rotulo="Em aberto">{reais(r.omie.dados.resultado.emAberto)}</Campo>
                  <Campo rotulo="Vencido">
                    <span className={cn(r.omie.dados.resultado.vencido > 0 && "text-destructive")}>
                      {reais(r.omie.dados.resultado.vencido)}
                    </span>
                  </Campo>
                  <Campo rotulo="Maior atraso">
                    {r.omie.dados.resultado.maiorAtrasoDias
                      ? `${r.omie.dados.resultado.maiorAtrasoDias} dia(s)`
                      : "Sem atraso"}
                  </Campo>
                  <Campo rotulo="Faturamento">
                    {r.omie.dados.resultado.bloqueado ? "Bloqueado" : "Liberado"}
                  </Campo>
                </dl>
              ))}
          </CartaoFonte>
        )}

        <CartaoFonte titulo="Pedidos no painel MiMo" fonte={r.painel}>
          {r.painel.estado === "ok" &&
            (r.painel.dados.pedidos === 0 ? (
              <p className="text-sm">
                Nenhum pedido no Tira-pedido com este CNPJ/CPF de faturamento.
              </p>
            ) : (
              <>
                <p className="text-sm">
                  {r.painel.dados.comprados} faturado(s) ({reais(r.painel.dados.valorComprado)}),{" "}
                  {r.painel.dados.emAndamento} em andamento, {r.painel.dados.cancelados}{" "}
                  cancelado(s).
                </p>
                <ul className="divide-y divide-border text-sm">
                  {r.painel.dados.ultimos.map((x) => (
                    <li key={x.numero} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span>
                        #{x.numero} · {dataBr(x.data)}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular-nums">{reais(x.total)}</span>
                        <MimoSelo tom={x.status === "cancelado" ? "erro" : "neutro"}>
                          {ROTULO_STATUS[x.status] ?? x.status}
                        </MimoSelo>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ))}
        </CartaoFonte>
      </div>

      <section className={cn(mimoCartao, "space-y-3")} aria-labelledby="manuais-titulo">
        <h3 id="manuais-titulo" className="text-base font-medium">
          Consultas manuais (sem API pública)
        </h3>
        <p className="text-sm text-muted-foreground">
          Abra, consulte o {r.documento.length === 14 ? "CNPJ" : "CPF"}{" "}
          <strong className="tabular-nums">{mascararDocumento(r.documento)}</strong> e, se encontrar
          algo, anexe o comprovante no histórico.
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {consultasManuais(r.documento).map((c) => (
            <li key={c.titulo}>
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-full flex-col rounded-xl border border-border p-3 text-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-1 font-medium">
                  {c.titulo} <ExternalLink aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">(abre em nova aba)</span>
                </span>
                <span className="text-muted-foreground">{c.descricao}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * Consulta antes da venda: junta Receita Federal, Omie, pedidos do painel e (pago, sob pedido) o
 * birô de crédito num parecer.
 * "Salvar no histórico" gera um PDF e abre o registro de análise já com o arquivo.
 */
export function MimoCreditoPreVenda({
  onSalvar,
  onHistorico,
}: {
  onSalvar: (dados: { documento: string; nome: string; arquivo: File; observacao: string }) => void;
  onHistorico: (documento: string) => void;
}) {
  const consultar = useServerFn(consultarPreVendaMimo);
  const [documento, setDocumento] = useState("");
  const [valor, setValor] = useState("");
  const [cep, setCep] = useState("");
  const [erro, setErro] = useState("");
  type Entrada = {
    documento: string;
    valor: number | null;
    cepEntrega: string | null;
    biro: boolean;
  };
  const [r, setR] = useState<ResultadoPreVenda | null>(null);
  const consulta = useMutation({
    mutationFn: (dados: Entrada) => consultar({ data: dados }),
    onMutate: () => setR(null),
    onSuccess: setR,
  });
  // Birô: refaz a consulta com o mesmo documento, valor e CEP, sem apagar o resultado na tela.
  const biro = useMutation({
    mutationFn: (dados: Entrada) => consultar({ data: { ...dados, biro: true } }),
    onSuccess: setR,
  });
  const pdf = useMutation({
    mutationFn: async (r: ResultadoPreVenda) => {
      const { pdfConsultaPreVenda } = await import("@/lib/mimo-credito-fontes-pdf");
      const extra = consulta.variables ?? { valor: null, cepEntrega: null };
      const blob = await pdfConsultaPreVenda(r, extra);
      const empresa = r.receita?.estado === "ok" ? r.receita.dados : null;
      const dia = r.consultadoEm.slice(0, 10);
      onSalvar({
        documento: r.documento,
        nome: empresa?.razaoSocial ?? "",
        arquivo: new File([blob], `consulta-pre-venda-${r.documento}-${dia}.pdf`, {
          type: "application/pdf",
        }),
        observacao: `Consulta automática antes da venda: ${ROTULO_NIVEL_RISCO[r.parecer.nivel]} — ${r.parecer.recomendacao.titulo}.`,
      });
    },
  });
  return (
    <section className="space-y-4" aria-labelledby="pre-venda-titulo">
      <form
        className={cn(mimoCartao, "space-y-4")}
        onSubmit={(e) => {
          e.preventDefault();
          setErro("");
          const doc = documentoAnaliseSchema.safeParse(documento);
          if (!doc.success) return setErro(doc.error.issues[0]?.message ?? "CNPJ/CPF inválido.");
          let v: number | null = null;
          try {
            v = valor.trim() ? centavos(valor) : null;
          } catch (x) {
            return setErro(x instanceof Error ? x.message : "Valor inválido.");
          }
          if (v !== null && v <= 0) return setErro("Informe um valor de pedido maior que zero.");
          const c = cep.replace(/\D/g, "");
          if (c && c.length !== 8) return setErro("O CEP de entrega precisa ter 8 dígitos.");
          biro.reset();
          consulta.mutate({ documento: doc.data, valor: v, cepEntrega: c || null, biro: false });
        }}
      >
        <div>
          <h2 id="pre-venda-titulo" className="text-lg">
            Consulta antes da venda
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Receita Federal, dívida ativa da União (PGFN), Omie e pedidos do painel num parecer só
            (grátis). Score, negativações e protestos vêm do birô, consultado à parte. Informe o
            valor e o CEP de entrega para o parecer comparar com o capital social e o endereço do
            CNPJ.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
          <label className="grid gap-1 text-sm">
            CNPJ ou CPF
            <Input
              inputMode="numeric"
              autoComplete="off"
              placeholder="00.000.000/0000-00"
              value={documento}
              onChange={(e) => setDocumento(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Valor do pedido (opcional)
            <Input
              inputMode="decimal"
              placeholder="Ex.: 3.500,00"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            CEP de entrega (opcional)
            <Input
              inputMode="numeric"
              placeholder="00000-000"
              value={cep}
              onChange={(e) => setCep(e.target.value)}
            />
          </label>
          <Button disabled={consulta.isPending}>
            {consulta.isPending ? (
              <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
            ) : (
              <Search aria-hidden="true" />
            )}
            Consultar
          </Button>
        </div>
        {(erro || consulta.isError) && (
          <MimoAviso tom="erro" role="alert">
            {erro ||
              (consulta.error instanceof Error && consulta.error.message
                ? consulta.error.message
                : "Não foi possível consultar.")}
          </MimoAviso>
        )}
        {pdf.isError && (
          <MimoAviso tom="erro" role="alert">
            Não foi possível gerar o PDF da consulta.
          </MimoAviso>
        )}
      </form>
      {r && (
        <Resultado
          r={r}
          salvando={pdf.isPending}
          onSalvar={() => pdf.mutate(r)}
          onHistorico={() => onHistorico(r.documento)}
          biro={{
            consultando: biro.isPending,
            erro: biro.isError
              ? biro.error instanceof Error && biro.error.message
                ? biro.error.message
                : "Não foi possível consultar o birô."
              : "",
            onConsultar: () => {
              const ultima = consulta.variables;
              if (ultima && ultima.documento === r.documento) biro.mutate(ultima);
            },
          }}
        />
      )}
    </section>
  );
}
