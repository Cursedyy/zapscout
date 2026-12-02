-- Apply after a verified backup, BEFORE publishing the matching code. Not applied by publishing.
-- Run once, as a whole (single transaction).
-- MiMo: Líder de marketing passa a ter o acesso do Gestor em todo o painel.
-- No banco a pessoa fica gravada como 'gestor' e o cargo "Líder de marketing" vira só um rótulo
-- (empresa_membros.cargo_rotulo). Assim todas as regras de gestão já existentes (políticas, RPCs e
-- funções que leem empresa_membros.papel direto) valem para ela sem reescrever nenhuma delas.
-- Marketing continua com o escopo restrito de sempre.
BEGIN;

ALTER TABLE public.empresa_membros ADD COLUMN IF NOT EXISTS cargo_rotulo text;
ALTER TABLE public.empresa_membros DROP CONSTRAINT IF EXISTS empresa_membros_cargo_rotulo_check;
ALTER TABLE public.empresa_membros ADD CONSTRAINT empresa_membros_cargo_rotulo_check
  CHECK (cargo_rotulo IS NULL OR (cargo_rotulo = 'lider_marketing' AND papel = 'gestor'));

-- Qualquer gravação de 'lider_marketing' (convite, troca de função ou edição direta) vira gestor + rótulo.
-- Roda depois de empresa_membros_guard_trg e antes de empresa_membros_sem_autoalteracao (ordem alfabética).
CREATE OR REPLACE FUNCTION public.empresa_membros_lider_marketing()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.papel = 'lider_marketing' THEN
    NEW.papel := 'gestor';
    NEW.cargo_rotulo := 'lider_marketing';
  ELSIF NEW.papel <> 'gestor' THEN
    NEW.cargo_rotulo := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS empresa_membros_lider_marketing ON public.empresa_membros;
CREATE TRIGGER empresa_membros_lider_marketing BEFORE INSERT OR UPDATE ON public.empresa_membros
FOR EACH ROW EXECUTE FUNCTION public.empresa_membros_lider_marketing();

-- Auditoria registra o cargo visível (Líder de marketing), não só o papel técnico.
CREATE OR REPLACE FUNCTION public.empresa_membros_auditar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE de text; para text;
BEGIN
  IF TG_OP <> 'INSERT' THEN de := CASE WHEN OLD.cargo_rotulo = 'lider_marketing' THEN 'lider_marketing' ELSE OLD.papel::text END; END IF;
  IF TG_OP <> 'DELETE' THEN para := CASE WHEN NEW.cargo_rotulo = 'lider_marketing' THEN 'lider_marketing' ELSE NEW.papel::text END; END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.mimo_auditoria_admin(empresa_id, autor_id, acao, alvo_user_id, contexto)
    VALUES (NEW.empresa_id, auth.uid(), 'convite', NEW.user_id, jsonb_build_object('papel', para, 'ativo', NEW.ativo));
  ELSIF TG_OP = 'UPDATE' THEN
    IF para IS DISTINCT FROM de THEN
      INSERT INTO public.mimo_auditoria_admin(empresa_id, autor_id, acao, alvo_user_id, contexto)
      VALUES (NEW.empresa_id, auth.uid(), 'alteracao_funcao', NEW.user_id, jsonb_build_object('de', de, 'para', para));
    END IF;
    IF NEW.ativo IS DISTINCT FROM OLD.ativo THEN
      INSERT INTO public.mimo_auditoria_admin(empresa_id, autor_id, acao, alvo_user_id, contexto)
      VALUES (NEW.empresa_id, auth.uid(), CASE WHEN NEW.ativo THEN 'reativacao' ELSE 'desativacao' END, NEW.user_id, jsonb_build_object('papel', para));
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.mimo_auditoria_admin(empresa_id, autor_id, acao, alvo_user_id, contexto)
    VALUES (OLD.empresa_id, auth.uid(), 'remocao', OLD.user_id, jsonb_build_object('papel', de));
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;

-- Tela Equipe: mostra "Líder de marketing" para quem tem o rótulo.
CREATE OR REPLACE FUNCTION public.mimo_listar_membros(_empresa uuid)
RETURNS TABLE(user_id uuid, papel empresa_papel, ativo boolean, email text, nome text, created_at timestamptz, leads_atribuidos bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tem_papel_empresa(_empresa, auth.uid(), ARRAY['administrador'::empresa_papel,'gestor'::empresa_papel]) THEN
    RAISE EXCEPTION 'acesso negado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT m.user_id,
         CASE WHEN m.cargo_rotulo = 'lider_marketing' THEN 'lider_marketing'::empresa_papel ELSE m.papel END,
         m.ativo, u.email::text, p.nome, m.created_at,
         (SELECT count(*) FROM public.mimo_leads l WHERE l.empresa_id = _empresa AND l.responsavel_id = m.user_id)
  FROM public.empresa_membros m
  LEFT JOIN auth.users u ON u.id = m.user_id
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.empresa_id = _empresa
  ORDER BY m.ativo DESC, m.created_at;
END $$;

-- Trocar de Líder de marketing para Gestor precisa limpar o rótulo (o papel técnico não muda).
CREATE OR REPLACE FUNCTION public.mimo_convidar_membro(_empresa uuid, _email text, _papel empresa_papel)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid; v_ativo boolean;
BEGIN
  IF NOT public.tem_papel_empresa(_empresa, auth.uid(), ARRAY['administrador'::empresa_papel]) THEN
    RAISE EXCEPTION 'acesso negado' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_user FROM auth.users WHERE lower(email) = lower(btrim(_email)) LIMIT 1;
  IF v_user IS NULL THEN RETURN 'conta_inexistente'; END IF;
  SELECT ativo INTO v_ativo FROM public.empresa_membros WHERE empresa_id = _empresa AND user_id = v_user;
  IF v_ativo IS TRUE THEN RETURN 'ja_membro'; END IF;
  IF v_ativo IS FALSE THEN
    IF v_user = auth.uid() THEN RAISE EXCEPTION 'acesso negado' USING ERRCODE = '42501'; END IF;
    UPDATE public.empresa_membros SET ativo = true, papel = _papel, cargo_rotulo = NULL WHERE empresa_id = _empresa AND user_id = v_user;
    RETURN 'reativado';
  END IF;
  INSERT INTO public.empresa_membros(empresa_id, user_id, papel, ativo, adicionado_por) VALUES (_empresa, v_user, _papel, true, auth.uid());
  RETURN 'adicionado';
END $$;

CREATE OR REPLACE FUNCTION public.mimo_alterar_papel(_empresa uuid, _user uuid, _papel empresa_papel)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tem_papel_empresa(_empresa, auth.uid(), ARRAY['administrador'::empresa_papel]) OR _user = auth.uid() THEN
    RAISE EXCEPTION 'acesso negado' USING ERRCODE = '42501';
  END IF;
  UPDATE public.empresa_membros SET papel = _papel, cargo_rotulo = NULL WHERE empresa_id = _empresa AND user_id = _user;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membro não encontrado'; END IF;
END $$;

-- Quem já é Líder de marketing passa a valer como Gestor (o gatilho acima faz a conversão).
UPDATE public.empresa_membros SET papel = 'lider_marketing' WHERE papel = 'lider_marketing';

COMMIT;
