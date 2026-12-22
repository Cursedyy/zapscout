-- Lead que recebeu o formulário de representante ou de influenciador e depois toca numa opção de revenda do
-- menu volta a ser revenda (0083). A função só conhecia os botões antigos ('quero distribuir' e 'quero
-- revender'): os quatro do menu de 21/12/2026 deixavam a conversa pausada, sem resposta, e o lead perdido.
-- Continua valendo só o texto exato do botão, nunca texto livre. Independe da publicação do código.
-- Troca exata sobre a função no ar: se o trecho não aparecer uma única vez, falha inteira. Não envia nada.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_agente_reabrir_revenda_apos_formulario()'::regprocedure);
  de constant text := $a$NOT IN ('quero distribuir','quero revender')$a$;
  n int := (length(d) - length(replace(d, de, ''))) / length(de);
BEGIN
  IF n <> 1 THEN RAISE EXCEPTION 'Trecho "%" encontrado % vez(es), esperado 1', de, n; END IF;
  EXECUTE replace(d, de, $b$NOT IN ('quero distribuir','quero revender',
  'tenho um empório ou loja de produtos naturais e quero revender','tenho um mercado e quero revender',
  'tenho uma farmácia ou loja de suplementos e quero revender','tenho outro negócio e quero revender')$b$);
END
$migration$;

COMMIT;
NOTIFY pgrst, 'reload schema';
