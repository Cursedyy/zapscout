-- Aplicar somente após verificar o backup do banco compartilhado.
-- Atualiza a mensagem da RPC instalada, preservando seu código e permissões.
DO $migracao$
DECLARE
  definicao text := pg_get_functiondef('public.mimo_tira_link_enviar(text,jsonb,integer)'::regprocedure);
  anterior constant text := $aviso$jsonb_build_array('Abaixo do mínimo de R$ 1.500,00')$aviso$;
  novo constant text := $aviso$jsonb_build_array('Abaixo do mínimo de R$ '||translate(to_char(_minimo::numeric/100,'FM999,999,990.00'),',.','.,'))$aviso$;
BEGIN
  IF position(novo IN definicao) > 0 AND position(anterior IN definicao) = 0 THEN
    RETURN;
  END IF;
  IF array_length(string_to_array(definicao, anterior), 1) <> 2 OR position(novo IN definicao) > 0 THEN
    RAISE EXCEPTION 'Definição inesperada de mimo_tira_link_enviar';
  END IF;
  EXECUTE replace(definicao, anterior, novo);
END
$migracao$;
