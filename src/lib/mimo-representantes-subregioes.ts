import { z } from "zod";

/**
 * Sub-regiões dentro de uma UF (ex.: SP por DDD no interior e por zona na capital).
 * Uma unidade cai na sub-região escolhida à mão (zona) ou, senão, na sub-região cuja lista de
 * cidades contém a cidade dela. O representante da sub-região vence o principal da UF; sem
 * representante ativo na sub-região, vale o principal da UF.
 */

export type SubregiaoRep = {
  id: string;
  empresa_id: string;
  uf: string;
  nome: string;
  /** Nomes das cidades como cadastrados (comparação por `chaveCidade`). */
  cidades: string[];
  /** Representante da sub-região; nulo = segue o principal da UF. */
  representante_id: string | null;
  versao: number;
  atualizado_por: string;
  updated_at: string;
};

/** Sub-região escolhida à mão para uma unidade da carteira (zona da capital). */
export type UnidadeSubregiao = {
  empresa_id: string;
  unidade_id: string;
  subregiao_id: string;
  atualizado_por: string;
  updated_at: string;
};

/**
 * Chave de cidade: sem acento, minúsculas, sem o sufixo " (UF)" do Omie e sem pontuação
 * ("Santa Bárbara d'Oeste" = "SANTA BARBARA D OESTE (SP)"; "Mogi-Mirim" = "Mogi Mirim").
 */
export function chaveCidade(cidade: string | null | undefined) {
  return (cidade ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*\([a-z]{2}\)\s*$/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type ContextoSubregioes = {
  porId: Map<string, SubregiaoRep>;
  /** `UF|chave da cidade` → sub-região. */
  porCidade: Map<string, SubregiaoRep>;
  /** Sub-região → representante ativo. */
  representante: Map<string, string>;
  /** Unidade → sub-região escolhida à mão. */
  zonaUnidade: Map<string, string>;
};

export function contextoSubregioes(input: {
  representantes: { id: string; ativo: boolean }[];
  subregioes?: SubregiaoRep[];
  unidadesSubregiao?: Pick<UnidadeSubregiao, "unidade_id" | "subregiao_id">[];
}): ContextoSubregioes {
  const ativos = new Set(input.representantes.filter((r) => r.ativo).map((r) => r.id));
  const ctx: ContextoSubregioes = {
    porId: new Map(),
    porCidade: new Map(),
    representante: new Map(),
    zonaUnidade: new Map(),
  };
  for (const s of input.subregioes ?? []) {
    ctx.porId.set(s.id, s);
    for (const c of s.cidades) {
      const k = `${s.uf}|${chaveCidade(c)}`;
      if (!ctx.porCidade.has(k)) ctx.porCidade.set(k, s);
    }
    if (s.representante_id && ativos.has(s.representante_id))
      ctx.representante.set(s.id, s.representante_id);
  }
  for (const u of input.unidadesSubregiao ?? [])
    if (ctx.porId.has(u.subregiao_id)) ctx.zonaUnidade.set(u.unidade_id, u.subregiao_id);
  return ctx;
}

/** Sub-região de um cliente: a escolhida à mão (se for da mesma UF) ou a da cidade. */
export function subregiaoDe(
  ctx: ContextoSubregioes | undefined,
  uf: string,
  cidade: string | null | undefined,
  zonaId?: string | null,
): SubregiaoRep | null {
  if (!ctx) return null;
  const zona = zonaId ? ctx.porId.get(zonaId) : undefined;
  if (zona && zona.uf === uf) return zona;
  return ctx.porCidade.get(`${uf}|${chaveCidade(cidade)}`) ?? null;
}

/** Representante ativo da sub-região do cliente, se houver. */
export function representanteDaSubregiao(
  ctx: ContextoSubregioes | undefined,
  uf: string,
  cidade: string | null | undefined,
  zonaId?: string | null,
) {
  const s = subregiaoDe(ctx, uf, cidade, zonaId);
  const rep = s ? ctx!.representante.get(s.id) : undefined;
  return { subregiao: s, representanteId: rep ?? null };
}

// ---------------------------------------------------------------- formulários / RPC

const UFS =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

export const subregiaoSchema = z
  .object({
    id: z.string().uuid().nullable(),
    versao: z.number().int().positive().nullable(),
    uf: z.string().refine((v) => UFS.includes(v), "UF inválida."),
    nome: z.string().trim().min(2, "Informe o nome.").max(100),
    cidades: z.array(z.string().trim().min(2).max(150)).max(1000),
    representante_id: z.string().uuid().nullable(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const vistas = new Set<string>();
    for (const c of s.cidades) {
      const k = chaveCidade(c);
      if (vistas.has(k)) ctx.addIssue({ code: "custom", message: `Cidade repetida: ${c}.` });
      vistas.add(k);
    }
  });
export type SubregiaoForm = z.infer<typeof subregiaoSchema>;

export const excluirSubregiaoSchema = z
  .object({ id: z.string().uuid(), versao: z.number().int().positive() })
  .strict();

export const unidadeSubregiaoSchema = z
  .object({ unidade_id: z.string().uuid(), subregiao_id: z.string().uuid().nullable() })
  .strict();

/** Uma cidade por linha (ou separadas por ponto e vírgula); linhas vazias ignoradas. */
export function lerCidades(texto: string) {
  return texto
    .split(/[\n;]/)
    .map((c) => c.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Cidades já usadas por outra sub-região da mesma UF (uma cidade só pode estar em uma). */
export function cidadesEmConflito(
  form: Pick<SubregiaoForm, "id" | "uf" | "cidades">,
  existentes: Pick<SubregiaoRep, "id" | "uf" | "nome" | "cidades">[],
) {
  const usadas = new Map<string, string>();
  for (const s of existentes)
    if (s.uf === form.uf && s.id !== form.id)
      for (const c of s.cidades) usadas.set(chaveCidade(c), s.nome);
  return form.cidades
    .filter((c) => usadas.has(chaveCidade(c)))
    .map((c) => ({ cidade: c, subregiao: usadas.get(chaveCidade(c))! }));
}
