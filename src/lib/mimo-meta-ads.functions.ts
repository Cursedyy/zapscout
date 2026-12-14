import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { META_MAX_BYTES } from '@/lib/mimo-meta-ads';

export const importarMetaAdsMimo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ nome: z.string().trim().min(1).max(200), texto: z.string().max(META_MAX_BYTES) }).parse(v))
  .handler(async ({ data, context }) => {
    const { executarImportacaoMeta } = await import('@/lib/mimo-meta-ads.server');
    return executarImportacaoMeta(context.supabase, context.userId, data.nome, data.texto);
  });

export const listarImportacoesMetaMimo = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exigirMimo } = await import('@/lib/mimo-leads.server');
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { data, error } = await context.supabase.from('mimo_meta_ads_importacoes')
      .select('id,importado_por,arquivo_nome,linhas_total,linhas_novas,linhas_atualizadas,linhas_com_erro,erros,periodo_inicio,periodo_fim,created_at')
      .eq('empresa_id', acesso.empresaId).order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error('Não foi possível carregar o histórico.');
    const { data: membros } = await context.supabase.from('empresa_membros').select('user_id,papel').eq('empresa_id', acesso.empresaId).order('created_at');
    const { AUTOR_AUTOMATICO_META } = await import('@/lib/mimo-meta-ads-api.server');
    const nomes = Object.fromEntries((membros ?? []).map((m, i) => [m.user_id, m.user_id === context.userId ? 'Você' : `Membro ${i + 1} · ${m.papel}`]));
    nomes[AUTOR_AUTOMATICO_META] = 'Automático';
    return {
      papel: acesso.papel,
      podeImportar: ['administrador', 'gestor', 'marketing', 'lider_marketing'].includes(acesso.papel),
      itens: (data ?? []).map(i => ({ ...i, responsavel: nomes[i.importado_por] ?? 'Membro removido' })),
    };
  });

export const conexaoMetaAdsMimo = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { situacaoConexaoMeta } = await import('@/lib/mimo-meta-ads-api.server');
    const { acesso: _a, ...situacao } = await situacaoConexaoMeta(context.supabase, context.userId);
    return situacao;
  });

export const sincronizarMetaAdsMimo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { sincronizarMetaAds } = await import('@/lib/mimo-meta-ads-api.server');
    return sincronizarMetaAds(context.supabase, context.userId);
  });

export const conversoesMetaMimo = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { situacaoConversoesMetaMimo } = await import('@/lib/mimo-meta-conversoes.server');
    return situacaoConversoesMetaMimo(context.supabase, context.userId);
  });

export const enviarConversoesMetaMimo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { situacaoConversoesMetaMimo, processarConversoesMetaMimo } = await import('@/lib/mimo-meta-conversoes.server');
    await situacaoConversoesMetaMimo(context.supabase, context.userId); // confere empresa e papel
    return processarConversoesMetaMimo();
  });

export const captacaoMetaMimo = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { listarCaptacao } = await import('@/lib/mimo-meta-captacao.server');
    return listarCaptacao(context.supabase, context.userId);
  });

export const definirCaptacaoMetaMimo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ id: z.string().regex(/^\d{1,40}$/), nome: z.string().max(300), captar: z.boolean() }).parse(v))
  .handler(async ({ data, context }) => {
    const { definirCaptacao } = await import('@/lib/mimo-meta-captacao.server');
    await definirCaptacao(context.supabase, context.userId, data);
  });
