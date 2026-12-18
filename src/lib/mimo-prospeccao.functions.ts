import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  campanhaProspeccaoSchema,
  contagemVazia,
  filtrosProspeccaoSchema,
  montarDestinosMensal,
  montarDestinosProspeccao,
  semNonoDigito,
  SITUACAO_PROSPECTAVEL,
  type ContagemEnvios,
  type ContatoProspeccao,
  type ConversaMensal,
  type EnvioMensal,
  type EstadoEnvio,
  type FiltrosProspeccao,
  type UnidadeProspeccao,
  type VinculoContatoProspeccao,
} from "./mimo-prospeccao";

type Table<R> = { Row: R; Insert: Partial<R>; Update: Partial<R>; Relationships: [] };
type Campanha = {
  id: string;
  empresa_id: string;
  nome: string;
  mensagem: string;
  vinculo_id: string;
  limite_diario: number;
  estado: "pausada" | "ativa" | "concluida";
  aviso: string;
  created_at: string;
  /** Migração 0102: dia em que a campanha do mês começa; vazio = primeiro contato. */
  inicio: string | null;
};
type Envio = {
  id: string;
  ordem: number;
  empresa_id: string;
  campanha_id: string;
  nome: string;
  unidade: string;
  telefone: string;
  estado: EstadoEnvio;
  motivo: string;
  enviado_em: string | null;
  /** Migração 0091: quando o contato respondeu SAIR. */
  saiu_em: string | null;
  contato_id: string | null;
  mes: string | null;
};
type ProspeccaoDB = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      mimo_prospeccao_campanhas: Table<Campanha>;
      mimo_prospeccao_envios: Table<Envio>;
      mimo_prospeccao_saidas: Table<{ empresa_id: string; telefone: string }>;
      mimo_redes_conversas: Table<ConversaMensal & { empresa_id: string }>;
      mimo_redes_mensagens: Table<{
        id: string;
        conversa_id: string;
        texto: string;
        direcao: string;
      }>;
      mimo_carteira_unidades: Table<UnidadeProspeccao & { empresa_id: string }>;
      mimo_carteira_contatos: Table<ContatoProspeccao & { empresa_id: string }>;
      mimo_carteira_contato_unidades: Table<VinculoContatoProspeccao & { empresa_id: string }>;
    };
    Functions: Database["public"]["Functions"] & {
      mimo_prospeccao_criar: { Args: { _empresa: string; _dados: Json }; Returns: Json };
      mimo_prospeccao_estado: {
        Args: { _empresa: string; _campanha: string; _estado: string };
        Returns: string;
      };
    };
  };
};
const client = (db: SupabaseClient<Database>) => db as unknown as SupabaseClient<ProspeccaoDB>;
const ausente = (e: { code?: string } | null) =>
  !!e && ["42P01", "PGRST205", "PGRST202", "42883"].includes(e.code ?? "");
const PAGINA = 1000;

async function acesso(c: { supabase: SupabaseClient<Database>; userId: string }) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(c.supabase, c.userId);
  if (!["administrador", "gestor"].includes(a.papel))
    throw Error("Acesso exclusivo à administração e gestão.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { ...a, admin: supabaseAdmin };
}

/** Lê uma tabela inteira da empresa em páginas (o PostgREST devolve no máximo 1.000 linhas). */
async function todas<R>(
  pagina: (
    de: number,
    ate: number,
  ) => PromiseLike<{ data: R[] | null; error: { code?: string } | null }>,
  maximo = 40,
) {
  const linhas: R[] = [];
  for (let i = 0; i < maximo; i++) {
    const r = await pagina(i * PAGINA, (i + 1) * PAGINA - 1);
    if (r.error) throw Error("Não foi possível ler a Carteira.");
    linhas.push(...(r.data ?? []));
    if ((r.data ?? []).length < PAGINA) return linhas;
  }
  throw Error("A Carteira é grande demais para uma campanha só; filtre por rede ou estado.");
}

async function carteira(admin: SupabaseClient<Database>, empresa: string) {
  const db = client(admin);
  const [unidades, vinculos, contatos] = await Promise.all([
    todas((de, ate) =>
      db
        .from("mimo_carteira_unidades")
        .select("id,nome,rede,grupo,uf,classe,situacao")
        .eq("empresa_id", empresa)
        .order("id")
        .range(de, ate),
    ),
    todas((de, ate) =>
      db
        .from("mimo_carteira_contato_unidades")
        .select("unidade_id,contato_id,papel")
        .eq("empresa_id", empresa)
        .order("unidade_id")
        .order("contato_id")
        .range(de, ate),
    ),
    todas((de, ate) =>
      db
        .from("mimo_carteira_contatos")
        .select("id,nome,telefone,whatsapp")
        .eq("empresa_id", empresa)
        .order("id")
        .range(de, ate),
    ),
  ]);
  return { unidades, vinculos, contatos };
}

/** Quem já é lead ou já foi abordado em outra campanha não entra na contagem da prévia. */
async function jaConhecidos(admin: SupabaseClient<Database>, empresa: string) {
  const db = client(admin);
  const [leads, envios] = await Promise.all([
    todas((de, ate) =>
      admin
        .from("mimo_leads")
        .select("telefone_normalizado")
        .eq("empresa_id", empresa)
        .not("telefone_normalizado", "is", null)
        .order("id")
        .range(de, ate),
    ),
    todas((de, ate) =>
      db
        .from("mimo_prospeccao_envios")
        .select("telefone")
        .eq("empresa_id", empresa)
        .order("ordem")
        .range(de, ate),
    ),
  ]);
  return {
    leads: new Set(leads.map((l) => semNonoDigito(l.telefone_normalizado ?? ""))),
    abordados: new Set(envios.map((e) => e.telefone)),
  };
}

const opcoes = (valores: string[]) =>
  [...new Set(valores.map((v) => v.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
const mascarar = (telefone: string) =>
  `+${telefone.slice(0, 4)} ${telefone.slice(4, 6)}•••-${telefone.slice(-4)}`;

async function previa(
  admin: SupabaseClient<Database>,
  empresa: string,
  filtros: FiltrosProspeccao,
) {
  const base = await carteira(admin, empresa);
  const conhecidos = await jaConhecidos(admin, empresa);
  const montado = montarDestinosProspeccao(base.unidades, base.vinculos, base.contatos, filtros);
  const novos = montado.destinos.filter(
    (d) =>
      !conhecidos.leads.has(semNonoDigito(d.telefone)) && !conhecidos.abordados.has(d.telefone),
  );
  return {
    base,
    destinos: novos,
    resumo: {
      unidades: montado.unidades,
      semCelular: montado.semCelular,
      repetidos: montado.repetidos,
      jaLeads: montado.destinos.filter((d) => conhecidos.leads.has(semNonoDigito(d.telefone)))
        .length,
      jaAbordados: montado.destinos.filter(
        (d) =>
          !conhecidos.leads.has(semNonoDigito(d.telefone)) && conhecidos.abordados.has(d.telefone),
      ).length,
      naFila: novos.length,
      exemplos: novos
        .slice(0, 5)
        .map((d) => ({ nome: d.nome, unidade: d.unidade, telefone: mascarar(d.telefone) })),
    },
  };
}

/** Campanha do mês: quem já respondeu ao nosso chip (ver montarDestinosMensal). */
async function destinosMensal(
  admin: SupabaseClient<Database>,
  empresa: string,
  filtros: FiltrosProspeccao,
  inicio: string,
  vinculoId: string,
) {
  const db = client(admin);
  const [unidades, conversas, envios, saidas] = await Promise.all([
    todas((de, ate) =>
      db
        .from("mimo_carteira_unidades")
        .select("id,nome,rede,grupo,uf,classe,situacao")
        .eq("empresa_id", empresa)
        .order("id")
        .range(de, ate),
    ),
    todas((de, ate) =>
      db
        .from("mimo_redes_conversas")
        .select("*")
        .eq("empresa_id", empresa)
        .order("id")
        .range(de, ate),
    ),
    todas((de, ate) =>
      db
        .from("mimo_prospeccao_envios")
        .select("id,telefone,nome,contato_id,mes")
        .eq("empresa_id", empresa)
        .order("ordem")
        .range(de, ate),
    ),
    todas((de, ate) =>
      db
        .from("mimo_prospeccao_saidas")
        .select("telefone")
        .eq("empresa_id", empresa)
        .order("telefone")
        .range(de, ate),
    ),
  ]);
  const mensagens: { conversa_id: string; texto: string }[] = [];
  for (let i = 0; i < conversas.length; i += 100) {
    const ids = conversas.slice(i, i + 100).map((c) => c.id);
    mensagens.push(
      ...(await todas((de, ate) =>
        db
          .from("mimo_redes_mensagens")
          .select("conversa_id,texto")
          .in("conversa_id", ids)
          .eq("direcao", "recebida")
          .order("id")
          .range(de, ate),
      )),
    );
  }
  const montado = montarDestinosMensal(
    {
      unidades,
      conversas,
      mensagens,
      envios: envios as EnvioMensal[],
      saidas: saidas.map((s) => s.telefone),
    },
    filtros,
    inicio,
    vinculoId,
  );
  const redes = new Map(unidades.map((u) => [u.id, u.rede]));
  return { ...montado, redes: montado.destinos.map((d) => redes.get(d.unidade_id) ?? "") };
}

/** Painel da prospecção em massa: números de envio, filtros possíveis e campanhas com contagem. */
export const painelProspeccaoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await acesso(context);
    const db = client(a.admin);
    const ler = (colunas: string) =>
      db
        .from("mimo_prospeccao_campanhas")
        .select(colunas)
        .eq("empresa_id", a.empresaId)
        .order("created_at", { ascending: false })
        .limit(50)
        .returns<Omit<Campanha, "empresa_id">[]>();
    const colunas = "id,nome,mensagem,vinculo_id,limite_diario,estado,aviso,created_at";
    let campanhas = await ler(`${colunas},inicio`);
    // Migração 0102 ainda não aplicada: a tela esconde a campanha do mês.
    const mensal = campanhas.error?.code !== "42703";
    if (!mensal) campanhas = await ler(colunas);
    if (ausente(campanhas.error)) return { disponivel: false as const };
    if (campanhas.error) throw Error("Não foi possível consultar as campanhas.");
    const { remetentesProspeccao } = await import("./mimo-prospeccao-remetente.server");
    const [remetentes, base, envios] = await Promise.all([
      remetentesProspeccao(a.admin, a.empresaId),
      carteira(a.admin, a.empresaId),
      todas((de, ate) =>
        db
          .from("mimo_prospeccao_envios")
          .select("campanha_id,estado")
          .eq("empresa_id", a.empresaId)
          .order("ordem")
          .range(de, ate),
      ),
    ]);
    const contagens = new Map<string, ContagemEnvios>();
    for (const e of envios) {
      const c = contagens.get(e.campanha_id) ?? contagemVazia();
      c[e.estado] += 1;
      contagens.set(e.campanha_id, c);
    }
    // Quem respondeu SAIR, por campanha. Sem a migração 0091 a coluna não existe: zero.
    const saidas = await db
      .from("mimo_prospeccao_envios")
      .select("campanha_id")
      .eq("empresa_id", a.empresaId)
      .not("saiu_em", "is", null)
      .limit(5000);
    if (saidas.error && saidas.error.code !== "42703")
      throw Error("Não foi possível consultar as campanhas.");
    const sairam = new Map<string, number>();
    for (const e of saidas.data ?? [])
      sairam.set(e.campanha_id, (sairam.get(e.campanha_id) ?? 0) + 1);
    return {
      disponivel: true as const,
      remetentes,
      mensal,
      naoAbordadas: base.unidades.filter((u) => u.situacao === SITUACAO_PROSPECTAVEL).length,
      opcoes: {
        redes: opcoes(base.unidades.map((u) => u.rede)),
        grupos: opcoes(base.unidades.map((u) => u.grupo)),
        ufs: opcoes(base.unidades.map((u) => u.uf.toUpperCase())),
      },
      campanhas: (campanhas.data ?? []).map((c) => ({
        ...c,
        inicio: c.inicio ?? null,
        numero: remetentes.find((r) => r.id === c.vinculo_id)?.numero ?? "",
        contagem: contagens.get(c.id) ?? contagemVazia(),
        sairam: sairam.get(c.id) ?? 0,
      })),
    };
  });

export const previaProspeccaoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(filtrosProspeccaoSchema)
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    return (await previa(a.admin, a.empresaId, data)).resumo;
  });

/** Quem receberia a campanha do mês, com os motivos de quem fica fora. */
export const previaMensalMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z
      .object({
        filtros: filtrosProspeccaoSchema,
        inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        vinculoId: z.string().uuid(),
      })
      .strict(),
  )
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    const { destinos, redes, ...fora } = await destinosMensal(
      a.admin,
      a.empresaId,
      data.filtros,
      data.inicio,
      data.vinculoId,
    );
    const { redesSemArteNoInicio } = await import("./mimo-campanhas-arte.server");
    return {
      ...fora,
      semArte: await redesSemArteNoInicio(a.empresaId, redes, data.inicio),
      naFila: destinos.length,
      exemplos: destinos.slice(0, 1).map((d) => ({ nome: d.nome, unidade: d.unidade })),
    };
  });

/** Cria a campanha PAUSADA. Os destinatários são calculados aqui, nunca recebidos da tela. */
export const criarProspeccaoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(campanhaProspeccaoSchema)
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    const { remetentesProspeccao } = await import("./mimo-prospeccao-remetente.server");
    const remetentes = await remetentesProspeccao(a.admin, a.empresaId);
    if (!remetentes.some((r) => r.id === data.vinculoId && r.permitido))
      throw Error("Escolha um número de envio diferente do número do agente de atendimento.");
    const { destinos } = data.inicio
      ? await destinosMensal(a.admin, a.empresaId, data.filtros, data.inicio, data.vinculoId)
      : await previa(a.admin, a.empresaId, data.filtros);
    if (!destinos.length)
      throw Error(
        data.inicio
          ? "Ninguém que respondeu a esse chip está livre para esse mês nesse filtro."
          : "Nenhum contato novo com celular nesse filtro.",
      );
    if (destinos.length > 5000) throw Error("Mais de 5.000 contatos: filtre por rede ou estado.");
    // RPC com o cliente da pessoa: a função confere o papel por auth.uid().
    const r = await client(context.supabase).rpc("mimo_prospeccao_criar", {
      _empresa: a.empresaId,
      _dados: {
        nome: data.nome,
        mensagem: data.mensagem,
        vinculo_id: data.vinculoId,
        limite_diario: data.limiteDiario,
        filtros: data.filtros,
        destinos,
        ...(data.inicio && { inicio: data.inicio }),
      } as unknown as Json,
    });
    if (r.error) throw Error(r.error.message || "Não foi possível criar a campanha.");
    return r.data as {
      id: string;
      na_fila: number;
      ja_sao_leads: number;
      ja_abordados: number;
      invalidos: number;
    };
  });

export const estadoProspeccaoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ id: z.string().uuid(), estado: z.enum(["ativa", "pausada"]) }).strict(),
  )
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    if (data.estado === "ativa") {
      const db = client(a.admin);
      const c = await db
        .from("mimo_prospeccao_campanhas")
        .select("*")
        .eq("empresa_id", a.empresaId)
        .eq("id", data.id)
        .maybeSingle();
      if (c.error || !c.data) throw Error("Campanha não encontrada.");
      if (c.data.inicio) {
        const { exigirArteMensal } = await import("./mimo-campanhas-arte.server");
        await exigirArteMensal(a.empresaId, data.id, c.data.inicio);
      }
      // Confere agora que o número está conectado, para não ligar uma campanha que pausaria sozinha.
      const { tokenRemetenteProspeccao } = await import("./mimo-prospeccao-remetente.server");
      try {
        await tokenRemetenteProspeccao(a.admin, a.empresaId, c.data.vinculo_id);
      } catch (erro) {
        throw Error(
          `Não dá para iniciar: ${erro instanceof Error && erro.message ? erro.message : "o número de envio está indisponível."}`,
        );
      }
    }
    const r = await client(context.supabase).rpc("mimo_prospeccao_estado", {
      _empresa: a.empresaId,
      _campanha: data.id,
      _estado: data.estado,
    });
    if (r.error) throw Error(r.error.message || "Não foi possível alterar a campanha.");
    return { estado: data.estado };
  });

export const enviosProspeccaoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    const consulta = (colunas: string) =>
      client(a.admin)
        .from("mimo_prospeccao_envios")
        .select(colunas)
        .eq("empresa_id", a.empresaId)
        .eq("campanha_id", data.id)
        .neq("estado", "pendente")
        .order("ordem", { ascending: false })
        .limit(300)
        .returns<Omit<Envio, "ordem" | "empresa_id" | "campanha_id">[]>();
    let r = await consulta("id,nome,unidade,telefone,estado,motivo,enviado_em,saiu_em");
    // Migração 0091 ainda não aplicada: sem a coluna saiu_em.
    if (r.error?.code === "42703")
      r = await consulta("id,nome,unidade,telefone,estado,motivo,enviado_em");
    if (r.error) throw Error("Não foi possível consultar os envios.");
    return (r.data ?? []).map((e) => ({ ...e, saiu_em: e.saiu_em ?? null }));
  });
