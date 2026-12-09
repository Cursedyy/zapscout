import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MimoAviso, mimoCampo, mimoCartao } from "@/components/mimo-ui";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  UFS_BR,
  type RepresentanteComercial,
  type UnidadeCarteiraRep,
} from "@/lib/mimo-representantes-comerciais";
import {
  cidadesEmConflito,
  contextoSubregioes,
  lerCidades,
  subregiaoDe,
  type SubregiaoRep,
  type UnidadeSubregiao,
} from "@/lib/mimo-representantes-subregioes";
import {
  carregarModeloSubregioesSp,
  definirSubregiaoUnidade,
  excluirSubregiaoRepresentantes,
  salvarSubregiaoRepresentantes,
} from "@/lib/mimo-representantes-comerciais.functions";

const CHAVE = ["mimo-representantes-comerciais"] as const;
const TABELA =
  "overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]";

export type BaseSubregioes = {
  representantes: RepresentanteComercial[];
  unidades: UnidadeCarteiraRep[];
  subregioes: SubregiaoRep[];
  unidadesSubregiao: UnidadeSubregiao[];
  subregioesDisponivel: boolean;
};

type FormSub = {
  id: string | null;
  versao: number | null;
  uf: string;
  nome: string;
  cidades: string;
  representante_id: string;
};

/**
 * Sub-regiões dentro da UF: cada uma com cidades e um representante responsável.
 * Clientes de cidades fora das listas (ex.: a capital, dividida por zona) recebem a
 * sub-região à mão aqui mesmo.
 */
export function SubregioesTab({ base }: { base: BaseSubregioes }) {
  const qc = useQueryClient();
  const [uf, setUf] = useState("SP");
  const [form, setForm] = useState<FormSub | null>(null);
  const reps = useMemo(
    () =>
      base.representantes
        .filter((r) => r.ativo)
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [base.representantes],
  );
  const nomeRep = useMemo(
    () => new Map(base.representantes.map((r) => [r.id, r.nome])),
    [base.representantes],
  );
  const daUf = base.subregioes
    .filter((s) => s.uf === uf)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const ctx = useMemo(() => contextoSubregioes(base), [base]);
  const { porSub, semSub } = useMemo(() => {
    const porSub = new Map<string, number>();
    const semSub: UnidadeCarteiraRep[] = [];
    for (const u of base.unidades) {
      const ufU = (u.uf ?? "").trim().toUpperCase();
      if (ufU !== uf) continue;
      const s = subregiaoDe(ctx, ufU, u.cidade, ctx.zonaUnidade.get(u.id));
      if (s) porSub.set(s.id, (porSub.get(s.id) ?? 0) + 1);
      else semSub.push(u);
    }
    semSub.sort(
      (a, b) => a.cidade.localeCompare(b.cidade, "pt-BR") || a.nome.localeCompare(b.nome, "pt-BR"),
    );
    return { porSub, semSub };
  }, [base.unidades, ctx, uf]);
  const modelo = useMutation({
    mutationFn: () => carregarModeloSubregioesSp(),
    onSuccess: async (r) => {
      toast.success(`${r.criadas} sub-regiões de SP criadas.`);
      await qc.invalidateQueries({ queryKey: CHAVE });
    },
    onError: (e) => toast.error(e.message),
  });
  const excluir = useMutation({
    mutationFn: (s: SubregiaoRep) =>
      excluirSubregiaoRepresentantes({ data: { id: s.id, versao: s.versao } }),
    onSuccess: async () => {
      toast.success("Sub-região excluída.");
      await qc.invalidateQueries({ queryKey: CHAVE });
    },
    onError: (e) => toast.error(e.message),
  });
  const [confirmar, setConfirmar] = useState<SubregiaoRep | null>(null);

  if (!base.subregioesDisponivel)
    return (
      <MimoAviso tom="atencao" role="status">
        Sub-regiões ainda não estão habilitadas no banco: falta aplicar a migração
        mimo-representantes-subregioes.sql. Até lá, os clientes seguem o representante da UF.
      </MimoAviso>
    );

  return (
    <section aria-label="Sub-regiões" className="space-y-4">
      <div className={cn(mimoCartao, "space-y-3")}>
        <p className="text-sm text-muted-foreground">
          Divida uma UF em sub-regiões (ex.: SP por DDD no interior e por zona na capital). O
          cliente segue o representante da sua sub-região; sem representante na sub-região, segue o
          principal da UF. Atribuição manual do cliente continua valendo acima de tudo.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">
            UF{" "}
            <select
              aria-label="UF das sub-regiões"
              className={cn(mimoCampo, "ml-1 w-auto")}
              value={uf}
              onChange={(e) => setUf(e.target.value)}
            >
              {UFS_BR.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <Button
            onClick={() =>
              setForm({ id: null, versao: null, uf, nome: "", cidades: "", representante_id: "" })
            }
          >
            Nova sub-região
          </Button>
          {uf === "SP" && (
            <Button variant="outline" disabled={modelo.isPending} onClick={() => modelo.mutate()}>
              {modelo.isPending ? "Criando…" : "Carregar mapa de SP (DDD + zonas da capital)"}
            </Button>
          )}
        </div>
      </div>

      {daUf.length ? (
        <div className={TABELA}>
          <table aria-label={`Sub-regiões de ${uf}`} className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                {["Sub-região", "Cidades", "Representante", "Clientes na carteira", ""].map(
                  (l, i) => (
                    <th key={i} className="whitespace-nowrap p-3 font-medium">
                      {l}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {daUf.map((s) => (
                <tr key={s.id} className="border-t border-border">
                  <td className="p-3 font-medium">{s.nome}</td>
                  <td className="p-3 tabular-nums">
                    {s.cidades.length ? s.cidades.length : "Escolhida à mão"}
                  </td>
                  <td className="p-3">
                    {s.representante_id ? (
                      (nomeRep.get(s.representante_id) ?? "—")
                    ) : (
                      <span className="text-muted-foreground">Principal da UF</span>
                    )}
                  </td>
                  <td className="p-3 tabular-nums">{porSub.get(s.id) ?? 0}</td>
                  <td className="whitespace-nowrap p-3 text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setForm({
                          id: s.id,
                          versao: s.versao,
                          uf: s.uf,
                          nome: s.nome,
                          cidades: s.cidades.join("\n"),
                          representante_id: s.representante_id ?? "",
                        })
                      }
                    >
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-1"
                      onClick={() => setConfirmar(s)}
                    >
                      Excluir
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={cn(mimoCartao, "text-sm text-muted-foreground")}>
          {uf} ainda não tem sub-regiões: todos os clientes seguem o principal da UF.
        </p>
      )}

      {daUf.length > 0 && semSub.length > 0 && (
        <SemSubregiao uf={uf} unidades={semSub} subregioes={daUf} />
      )}

      {form && (
        <FormSubregiao
          inicial={form}
          representantes={reps}
          existentes={base.subregioes}
          fechar={() => setForm(null)}
        />
      )}
      {confirmar && (
        <Dialog open onOpenChange={(o) => !o && setConfirmar(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Excluir {confirmar.nome}?</DialogTitle>
              <DialogDescription>
                Os clientes desta sub-região voltam a seguir o principal da UF. Zonas escolhidas à
                mão para ela são apagadas. Fica registrado no histórico.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmar(null)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                disabled={excluir.isPending}
                onClick={() => excluir.mutate(confirmar, { onSuccess: () => setConfirmar(null) })}
              >
                Excluir
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

/** Clientes da UF fora de qualquer sub-região (ex.: capital sem zona): escolher à mão. */
function SemSubregiao(props: {
  uf: string;
  unidades: UnidadeCarteiraRep[];
  subregioes: SubregiaoRep[];
}) {
  const qc = useQueryClient();
  const [limite, setLimite] = useState(25);
  const salvar = useMutation({
    mutationFn: (v: { unidade_id: string; subregiao_id: string }) =>
      definirSubregiaoUnidade({ data: v }),
    onSuccess: async () => {
      toast.success("Sub-região do cliente salva.");
      await qc.invalidateQueries({ queryKey: CHAVE });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className={cn(mimoCartao, "space-y-3")}>
      <div>
        <h3 className="font-medium">
          Clientes de {props.uf} sem sub-região ({props.unidades.length})
        </h3>
        <p className="text-sm text-muted-foreground">
          A cidade deles não está em nenhuma lista (ex.: capital, que vai por zona). Enquanto não
          escolher, seguem o principal da UF.
        </p>
      </div>
      <ul className="divide-y divide-border text-sm">
        {props.unidades.slice(0, limite).map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{u.nome}</span>
              <span className="ml-2 text-xs text-muted-foreground">{u.cidade || "sem cidade"}</span>
            </span>
            <select
              aria-label={`Sub-região de ${u.nome}`}
              className={cn(mimoCampo, "w-auto max-w-full")}
              value=""
              disabled={salvar.isPending}
              onChange={(e) =>
                e.target.value && salvar.mutate({ unidade_id: u.id, subregiao_id: e.target.value })
              }
            >
              <option value="">Escolher sub-região…</option>
              {props.subregioes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {props.unidades.length > limite && (
        <Button variant="outline" size="sm" onClick={() => setLimite(limite + 50)}>
          Mostrar mais
        </Button>
      )}
    </div>
  );
}

function FormSubregiao(props: {
  inicial: FormSub;
  representantes: RepresentanteComercial[];
  existentes: SubregiaoRep[];
  fechar: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState(props.inicial);
  const cidades = lerCidades(f.cidades);
  const conflitos = cidadesEmConflito({ id: f.id, uf: f.uf, cidades }, props.existentes);
  const salvar = useMutation({
    mutationFn: () =>
      salvarSubregiaoRepresentantes({
        data: {
          id: f.id,
          versao: f.versao,
          uf: f.uf,
          nome: f.nome,
          cidades,
          representante_id: f.representante_id || null,
        },
      }),
    onSuccess: async () => {
      toast.success("Sub-região salva.");
      await qc.invalidateQueries({ queryKey: CHAVE });
      props.fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && props.fechar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {f.id ? `Editar ${props.inicial.nome}` : `Nova sub-região de ${f.uf}`}
          </DialogTitle>
          <DialogDescription>
            Deixe as cidades em branco para uma sub-região escolhida à mão (ex.: zona da capital).
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
        >
          <label className="block text-sm">
            Nome
            <Input
              className="mt-1"
              required
              minLength={2}
              maxLength={100}
              value={f.nome}
              onChange={(e) => setF({ ...f, nome: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            Representante
            <select
              className={cn(mimoCampo, "mt-1")}
              value={f.representante_id}
              onChange={(e) => setF({ ...f, representante_id: e.target.value })}
            >
              <option value="">Nenhum (segue o principal da UF)</option>
              {props.representantes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Cidades (uma por linha) · {cidades.length}
            <Textarea
              className="mt-1 min-h-40"
              value={f.cidades}
              onChange={(e) => setF({ ...f, cidades: e.target.value })}
            />
          </label>
          {conflitos.length > 0 && (
            <MimoAviso tom="erro" role="alert">
              Já estão em outra sub-região:{" "}
              {conflitos
                .slice(0, 5)
                .map((c) => `${c.cidade} (${c.subregiao})`)
                .join(", ")}
              {conflitos.length > 5 && ` e mais ${conflitos.length - 5}`}.
            </MimoAviso>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={props.fechar}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={salvar.isPending || f.nome.trim().length < 2 || conflitos.length > 0}
            >
              Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
