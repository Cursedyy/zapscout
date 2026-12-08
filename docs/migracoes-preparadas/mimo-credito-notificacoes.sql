-- Preparada, não aplicada. Aplicar inteira pelo editor SQL do Lovable depois de conferir o backup.
-- Idempotente: pode rodar de novo sem efeito colateral.
--
-- Aviso no sino quando uma análise de crédito é anexada: administrador, gestor e administrativo
-- ativos. Ficam de fora vendedor, marketing e líder de marketing (que no banco é gestor com
-- cargo_rotulo 'lider_marketing', migração 0075) e a própria pessoa que anexou.
CREATE OR REPLACE FUNCTION public.mimo_credito_notificar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  INSERT INTO public.notificacoes(user_id,tipo,titulo,descricao,link)
  SELECT DISTINCT m.user_id,'credito','Nova análise de crédito',
    NEW.cliente_nome || ' · anexada por ' || NEW.registrado_por_nome, '/mimo/analise-credito'
  FROM public.empresa_membros m
  JOIN public.empresas e ON e.id=m.empresa_id AND e.slug='mimo' AND e.ativa
  JOIN auth.users u ON u.id=m.user_id
  WHERE m.empresa_id=NEW.empresa_id AND m.ativo
    AND m.papel IN ('administrador','gestor','administrativo')
    AND m.cargo_rotulo IS DISTINCT FROM 'lider_marketing'
    AND m.user_id<>NEW.registrado_por;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Falha no aviso nunca impede o registro da análise.
  RAISE WARNING 'mimo_credito_notificar: %', SQLERRM;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.mimo_credito_notificar() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS mimo_credito_notificar ON public.mimo_analises_credito;
CREATE TRIGGER mimo_credito_notificar
  AFTER INSERT ON public.mimo_analises_credito FOR EACH ROW
  EXECUTE FUNCTION public.mimo_credito_notificar();
