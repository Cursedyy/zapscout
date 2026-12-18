-- Autorização para receber mensagens (18/12/2026): responder não é autorizar. A equipe marca, na
-- conversa da loja, quem autorizou receber as novidades da MiMo. Só acrescenta colunas vazias;
-- nada é enviado e nenhuma conversa muda. Acesso continua só pelo service_role (0094).
ALTER TABLE public.mimo_redes_conversas ADD COLUMN IF NOT EXISTS autorizou_em timestamptz;
ALTER TABLE public.mimo_redes_conversas ADD COLUMN IF NOT EXISTS autorizou_por uuid REFERENCES auth.users(id) ON DELETE SET NULL;

NOTIFY pgrst, 'reload schema';
