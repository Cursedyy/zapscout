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
  ROTULO_NIVEL_RISCO,
  consultasManuais,
  sancaoVigente,
  type FonteConsulta,
  type NivelRisco,
  type NivelSinal,
} from "@/lib/mimo-credito-fontes";
import { consultarPreVendaMimo, type ResultadoPreVenda } from "@/lib/mimo-credito-fontes.functions";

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

function Resultado({
  r,
  onSalvar,
  onHistorico,
  salvando,
}: {
  r: ResultadoPreVenda;
  onSalvar: () => void;
  onHistorico: () => void;
  salvando: boolean;
}) {
  const p = r.parecer;
  const empresa = r.receita?.estado === "ok" ? r.receita.dados : null;
  const hoje = r.consultadoEm.slice(0, 10);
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
        <p className="text-xs text-muted-foreground">
          Informativo: não bloqueia pedido. Score, protestos e negativações dependem de consulta de
          birô (veja as consultas manuais abaixo).
        </p>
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

        <CartaoFonte titulo="Sanções federais (CEIS e CNEP)" fonte={r.sancoes}>
          {r.sancoes.estado === "ok" &&
            (r.sancoes.dados.length === 0 ? (
              <p className="text-sm">
                Nenhum registro no Cadastro de Empresas Inidôneas e Suspensas (CEIS) nem no Cadastro
                Nacional de Empresas Punidas (CNEP).
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {r.sancoes.dados.map((s, i) => (
                  <li key={i} className="border-l-2 border-border pl-3">
                    <MimoSelo tom={sancaoVigente(s, hoje) ? "erro" : "neutro"}>
                      {s.cadastro} · {sancaoVigente(s, hoje) ? "vigente" : "encerrada"}
                    </MimoSelo>
                    <p className="mt-1">{s.tipo}</p>
                    <p className="text-xs text-muted-foreground">
                      {s.orgao} · de {dataBr(s.inicio)} a {dataBr(s.fim)}
                    </p>
                  </li>
                ))}
              </ul>
            ))}
        </CartaoFonte>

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
 * Consulta antes da venda: junta Receita Federal, sanções, Omie e pedidos do painel num parecer.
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
  const consulta = useMutation({
    mutationFn: (dados: { documento: string; valor: number | null; cepEntrega: string | null }) =>
      consultar({ data: dados }),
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
  const r = consulta.data;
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
          consulta.mutate({ documento: doc.data, valor: v, cepEntrega: c || null });
        }}
      >
        <div>
          <h2 id="pre-venda-titulo" className="text-lg">
            Consulta antes da venda
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Receita Federal, sanções federais, Omie e pedidos do painel num parecer só. Informe o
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
        />
      )}
    </section>
  );
}
