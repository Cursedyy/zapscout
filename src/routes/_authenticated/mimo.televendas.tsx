import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  consultarTelevendas,
  salvarTelevendas,
  validarTelevendas,
} from "@/lib/mimo-televendas.functions";
import { calcularDre, documentoDreSchema, documentoDreVazio } from "@/lib/mimo-televendas-dre";
import {
  salvarTelevendasSchema,
  validarTelevendasSchema,
  type MetasTelevendas,
} from "@/lib/mimo-televendas";
import { hojeMimo } from "@/lib/mimo-periodo";
import type { RegistroTele } from "@/lib/mimo-televendas.server";
import { MimoTelevendasDreVisoes } from "@/components/mimo-televendas-dre-visoes";
import { MimoTelevendasEditor } from "@/components/mimo-televendas-editor";
import { MimoTelevendasOperacional } from "@/components/mimo-televendas-operacional";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/mimo/televendas")({
  component: TelevendasPage,
});
type Consulta = Extract<Awaited<ReturnType<typeof consultarTelevendas>>, { disponivel: true }>;
function TelevendasPage() {
  const [competencia, setCompetencia] = useState(`${hojeMimo().slice(0, 7)}-01`),
    consultar = useServerFn(consultarTelevendas);
  const q = useQuery({
    queryKey: ["mimo-televendas", competencia],
    queryFn: () => consultar({ data: competencia }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <header>
        <h1 className="text-2xl font-semibold">Tele Vendas · gestão mensal</h1>
        <p className="text-muted-foreground">
          DRE gerencial, resumo executivo e performance operacional.
        </p>
      </header>
      <label className="grid max-w-xs gap-1">
        Competência
        <Input
          type="month"
          value={competencia.slice(0, 7)}
          onChange={(e) => {
            if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value))
              setCompetencia(`${e.target.value}-01`);
          }}
        />
      </label>
      {q.isPending && <p role="status">Carregando Tele Vendas…</p>}
      {q.error && (
        <div role="alert">
          <p>{q.error.message}</p>
          <Button onClick={() => q.refetch()}>Tentar novamente</Button>
        </div>
      )}
      {q.data && !q.data.disponivel && <p role="status">{q.data.motivo}</p>}
      {q.data?.disponivel && (
        <MesTele
          key={`${competencia}:${q.data.registro?.versao ?? 0}`}
          competencia={competencia}
          consulta={q.data}
          atualizar={() => q.refetch()}
        />
      )}
    </main>
  );
}
function Evidencia({ registro }: { registro: RegistroTele }) {
  return (
    <div className="rounded border p-3 text-sm">
      <p>
        Versão {registro.versao} ·{" "}
        {registro.estado === "validado" ? "Validado pela gestão" : "Rascunho não validado"}
      </p>
      <p>Fonte Financeiro: {registro.fonte}</p>
      {registro.estado === "validado" && (
        <>
          <p>Responsável financeiro: {registro.responsavel_financeiro}</p>
          <p className="break-words">Comprovação: {registro.comprovacao}</p>
          <p>
            Validação em {registro.validado_em} · autor {registro.validado_por}
          </p>
        </>
      )}
      {registro.motivo && <p>Motivo da revisão: {registro.motivo}</p>}
      <p>
        Última gravação: {registro.atualizado_em} · autor {registro.autor_id}
      </p>
    </div>
  );
}
function MesTele({
  competencia,
  consulta,
  atualizar,
}: {
  competencia: string;
  consulta: Consulta;
  atualizar: () => Promise<unknown>;
}) {
  const r = consulta.registro,
    [documento, setDocumento] = useState(r?.documento ?? documentoDreVazio(competencia)),
    [metas, setMetas] = useState<MetasTelevendas>(r?.metas ?? {});
  const [fonte, setFonte] = useState(r?.fonte ?? ""),
    [motivo, setMotivo] = useState(""),
    [responsavel, setResponsavel] = useState(""),
    [comprovacao, setComprovacao] = useState("");
  const [editando, setEditando] = useState(r?.estado !== "validado"),
    [sujo, setSujo] = useState(false),
    [ocupado, setOcupado] = useState(false),
    [erro, setErro] = useState<string | null>(null),
    [versao, setVersao] = useState<number | null>(null);
  const salvar = useServerFn(salvarTelevendas),
    validar = useServerFn(validarTelevendas);
  const antiga = consulta.historico.find((h) => h.versao === versao),
    visivel = antiga?.documento ?? documento;
  const parsed = documentoDreSchema.safeParse(visivel),
    calculo = parsed.success ? calcularDre(parsed.data) : null;
  async function executar(acao: "salvar" | "validar") {
    setErro(null);
    setOcupado(true);
    try {
      if (acao === "salvar") {
        if (r?.estado === "validado" && motivo.trim().length < 5)
          throw Error("Informe o motivo da revisão, com pelo menos cinco caracteres.");
        const input = salvarTelevendasSchema.safeParse({
          competencia,
          versao: r?.versao ?? 0,
          documento,
          metas,
          fonte,
          motivo,
        });
        if (!input.success)
          throw Error(
            "Confira os valores e a identificação da fonte Financeiro. Não foi salvo nenhum campo.",
          );
        await salvar({ data: input.data });
      } else {
        const input = validarTelevendasSchema.safeParse({
          competencia,
          versao: r?.versao,
          responsavelFinanceiro: responsavel,
          comprovacao,
        });
        if (!input.success)
          throw Error("Informe o responsável financeiro e a referência da comprovação.");
        await validar({ data: input.data });
      }
      setSujo(false);
      await atualizar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
    } finally {
      setOcupado(false);
    }
  }
  const fechado = antiga ?? r,
    op = antiga
      ? antiga.operacional
      : r?.estado === "validado" && !editando
        ? r.operacional
        : consulta.operacional;
  return (
    <div className="space-y-6">
      {r ? (
        <Evidencia registro={r} />
      ) : (
        <p role="status">
          Competência sem registros. Preencha os dados fornecidos pelo Financeiro para criar um
          rascunho.
        </p>
      )}
      {erro && (
        <p role="alert" className="text-destructive">
          {erro}
        </p>
      )}
      {r?.estado === "validado" && !editando && (
        <Button
          onClick={() => {
            setEditando(true);
            setVersao(null);
          }}
        >
          Iniciar revisão
        </Button>
      )}
      {editando && (
        <fieldset disabled={ocupado} className="space-y-4 rounded border p-4">
          <legend className="font-semibold">Dados mensais · rascunho</legend>
          <label className="grid gap-1">
            Fonte ou referência do Financeiro
            <Input
              value={fonte}
              maxLength={500}
              onChange={(e) => {
                setFonte(e.target.value);
                setSujo(true);
              }}
            />
          </label>
          {r?.estado === "validado" && (
            <label className="grid gap-1">
              Motivo obrigatório da revisão
              <Input value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} />
            </label>
          )}
          <MimoTelevendasEditor
            documento={documento}
            alterar={(d) => {
              setDocumento(d);
              setSujo(true);
              setVersao(null);
            }}
          />
          <Button onClick={() => executar("salvar")}>Salvar rascunho e metas</Button>
          {r?.estado === "rascunho" && (
            <div className="space-y-3 border-t pt-4">
              <h3 className="font-semibold">Validação pela gestão</h3>
              <p className="text-sm">
                Confirme com o Financeiro os valores desta versão. Alterações posteriores exigem uma
                nova revisão.
              </p>
              <label className="grid gap-1">
                Nome do responsável financeiro
                <Input
                  value={responsavel}
                  maxLength={200}
                  onChange={(e) => setResponsavel(e.target.value)}
                />
              </label>
              <label className="grid gap-1">
                Referência da comprovação financeira
                <Input
                  value={comprovacao}
                  maxLength={1000}
                  onChange={(e) => setComprovacao(e.target.value)}
                />
              </label>
              <Button disabled={sujo || !consulta.operacional} onClick={() => executar("validar")}>
                Validar versão salva
              </Button>
              {sujo && <p>Salve as alterações antes de validar.</p>}
            </div>
          )}
        </fieldset>
      )}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">DRE gerencial</h2>
        <label className="flex flex-wrap items-center gap-2">
          Versão exibida
          <select
            className="rounded border bg-background p-2"
            value={versao ?? "atual"}
            onChange={(e) => setVersao(e.target.value === "atual" ? null : Number(e.target.value))}
          >
            <option value="atual">Atual{sujo ? " · alterações não salvas" : ""}</option>
            {consulta.historico.map((h) => (
              <option key={h.versao} value={h.versao}>
                Versão {h.versao} · {h.estado}
              </option>
            ))}
          </select>
        </label>
        {antiga && <Evidencia registro={antiga} />}
        <p className="text-sm">
          Histórico mensal: última versão salva por competência, incluindo rascunhos. Consulte o
          estado de cada mês abaixo.
        </p>
        {!parsed.success && (
          <p role="alert">Há campos inválidos. Corrija-os para calcular a prévia.</p>
        )}
        <MimoTelevendasDreVisoes
          dados={calculo}
          historico={consulta.ano.map((m) => calcularDre(m.documento))}
        />
      </section>
      {consulta.erroOperacional && !op && <p role="status">{consulta.erroOperacional}</p>}
      <p className="text-sm">
        {fechado?.estado === "validado" && !editando
          ? "Indicadores preservados na validação desta versão."
          : "Indicadores operacionais ao vivo; dados financeiros permanecem manuais."}
      </p>
      <MimoTelevendasOperacional
        competencia={competencia}
        operacional={op}
        metas={antiga?.metas ?? metas}
        alterar={
          editando && !antiga && !ocupado
            ? (m) => {
                setMetas(m);
                setSujo(true);
              }
            : undefined
        }
      />
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">
          Performance consolidada mensal · {competencia.slice(0, 4)}
        </h2>
        <p className="text-sm">
          Somente versões validadas possuem fotografia operacional. Rascunhos permanecem
          identificados como não validados.
        </p>
        {consulta.ano.length === 0 && <p>Sem meses registrados neste ano.</p>}
        {consulta.ano.map((m) => (
          <details key={m.competencia} className="rounded border p-3">
            <summary>
              {m.competencia.slice(0, 7)} · {m.estado} · versão {m.versao}
            </summary>
            <Evidencia registro={m} />
            <MimoTelevendasOperacional
              competencia={m.competencia}
              operacional={m.operacional}
              metas={m.metas}
            />
          </details>
        ))}
      </section>
    </div>
  );
}
