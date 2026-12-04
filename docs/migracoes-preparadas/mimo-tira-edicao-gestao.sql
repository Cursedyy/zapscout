-- Preparada, não aplicada. Aplicar inteira (em transação) pelo editor SQL do Lovable depois de conferir o backup.
-- Pedido do usuário em 04/12/2026: administrador e gestor editam o pedido sempre, em qualquer estado
-- (faturado, enviado, entregue ou cancelado), por exemplo para corrigir antes de enviar ao Omie.
--
-- * mimo_tira_salvar: em pedido fora dos estados comerciais, só administrador/gestor salvam e o estado
--   não muda (mudar o estado continua sendo pelas ações de status). Nesse caso a RPC marca a transação
--   com o id do pedido (mimo.tira_edicao_gestao) antes do UPDATE.
-- * mimo_tira_guard: com essa marca para o mesmo pedido, deixa de barrar "pedido encerrado" e
--   "valores comerciais bloqueados após faturamento". As demais travas (totais, cotação, PIX,
--   faturamento, transições) continuam. Cada salvamento continua versionado no histórico.
-- O navegador não escreve no banco nem chama estas funções; a marca só é posta pela RPC.
-- Patch sobre o texto das funções vigentes (não depende de qual migração as criou); se o trecho
-- esperado não existir, para com erro e nada muda. Idempotente.

DO $patch$
DECLARE anterior text; atual text;
BEGIN
  SELECT pg_get_functiondef('public.mimo_tira_salvar(uuid,uuid,uuid,integer,jsonb,bigint,bigint,bigint,integer)'::regprocedure) INTO anterior;
  IF position('mimo.tira_edicao_gestao' in anterior) > 0 THEN RETURN; END IF;
  atual := replace(anterior,
    $a$IF novo NOT IN ('rascunho','aguardando_pagamento','confirmado') THEN RAISE EXCEPTION 'estado exige ação própria'$a$,
    $b$IF novo NOT IN ('rascunho','aguardando_pagamento','confirmado') AND NOT (public.tem_papel_empresa(_empresa,_ator,ARRAY['administrador','gestor']::public.empresa_papel[]) AND novo IS NOT DISTINCT FROM (SELECT x.status FROM public.mimo_tira_pedidos x WHERE x.id=_id)) THEN RAISE EXCEPTION 'estado exige ação própria'$b$);
  IF atual = anterior THEN RAISE EXCEPTION 'mimo_tira_salvar incompatível: checagem do estado novo ausente'; END IF;
  anterior := atual;
  atual := replace(anterior,
    $a$IF p.status NOT IN ('rascunho','aguardando_pagamento','confirmado') THEN RAISE EXCEPTION 'edição bloqueada' USING ERRCODE='42501'; END IF;$a$,
    $b$IF p.status NOT IN ('rascunho','aguardando_pagamento','confirmado') THEN
      -- Fora dos estados comerciais: só a gestão edita, sem mudar o estado (decisão do usuário, 04/12/2026).
      IF novo IS DISTINCT FROM p.status OR NOT public.tem_papel_empresa(_empresa,_ator,ARRAY['administrador','gestor']::public.empresa_papel[]) THEN RAISE EXCEPTION 'edição bloqueada' USING ERRCODE='42501'; END IF;
      PERFORM set_config('mimo.tira_edicao_gestao', p.id::text, true);
    END IF;$b$);
  IF atual = anterior THEN RAISE EXCEPTION 'mimo_tira_salvar incompatível: trava de edição ausente'; END IF;
  EXECUTE atual;
END $patch$;

DO $patch$
DECLARE anterior text; atual text; liberado constant text := $c$ AND coalesce(current_setting('mimo.tira_edicao_gestao',true),'') IS DISTINCT FROM NEW.id::text$c$;
BEGIN
  SELECT pg_get_functiondef('public.mimo_tira_guard()'::regprocedure) INTO anterior;
  IF position('mimo.tira_edicao_gestao' in anterior) > 0 THEN RETURN; END IF;
  atual := replace(anterior,
    $a$IF OLD.status IN ('entregue','cancelado') THEN RAISE EXCEPTION 'pedido encerrado'$a$,
    $b$IF OLD.status IN ('entregue','cancelado')$b$ || liberado || $b$ THEN RAISE EXCEPTION 'pedido encerrado'$b$);
  IF atual = anterior THEN RAISE EXCEPTION 'mimo_tira_guard incompatível: trava de pedido encerrado ausente'; END IF;
  anterior := atual;
  atual := replace(anterior,
    $a$<>(OLD.documento - 'status' - 'pagamento') THEN RAISE EXCEPTION 'valores comerciais bloqueados após faturamento'$a$,
    $b$<>(OLD.documento - 'status' - 'pagamento')$b$ || liberado || $b$ THEN RAISE EXCEPTION 'valores comerciais bloqueados após faturamento'$b$);
  IF atual = anterior THEN RAISE EXCEPTION 'mimo_tira_guard incompatível: trava do documento ausente'; END IF;
  anterior := atual;
  atual := replace(anterior,
    $a$<>(OLD.total,OLD.produtos,OLD.frete) THEN RAISE EXCEPTION 'valores comerciais bloqueados após faturamento'$a$,
    $b$<>(OLD.total,OLD.produtos,OLD.frete)$b$ || liberado || $b$ THEN RAISE EXCEPTION 'valores comerciais bloqueados após faturamento'$b$);
  IF atual = anterior THEN RAISE EXCEPTION 'mimo_tira_guard incompatível: trava dos totais ausente'; END IF;
  EXECUTE atual;
END $patch$;
