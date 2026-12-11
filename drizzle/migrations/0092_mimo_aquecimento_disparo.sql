-- Aquecimento automático dos chips de disparo da prospecção em massa.
-- Os chips (conexões comerciais adicionais com finalidade "entrada") trocam mensagens curtas
-- entre si, das 8h às 21h, para o WhatsApp não ver um número novo que só fala com desconhecidos.
-- O webhook ignora mensagens entre esses chips: nada disso vira lead.
-- Só o servidor (service_role) lê e escreve: o painel passa por funções de servidor que conferem
-- o papel (administrador liga e desliga; gestor só vê). Nada é enviado por esta migração.

CREATE TABLE IF NOT EXISTS public.mimo_aquecimento_disparo (
 empresa_id uuid PRIMARY KEY REFERENCES public.empresas(id),
 ativo boolean NOT NULL DEFAULT false,
 -- Último dia (São Paulo) em que o aquecimento roda.
 ate date NOT NULL,
 atualizado_por uuid REFERENCES auth.users(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mimo_aquecimento_mensagens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 conversa uuid NOT NULL,
 passo smallint NOT NULL CHECK (passo BETWEEN 1 AND 6),
 de_vinculo uuid NOT NULL REFERENCES public.mimo_whatsapp_vinculos(id),
 para_vinculo uuid NOT NULL REFERENCES public.mimo_whatsapp_vinculos(id),
 texto text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 300),
 estado text NOT NULL DEFAULT 'agendada' CHECK (estado IN ('agendada','enviando','enviada','falha','cancelada')),
 agendada_para timestamptz NOT NULL DEFAULT now(),
 enviada_em timestamptz,
 message_id text CHECK (message_id IS NULL OR length(message_id) <= 200),
 motivo text NOT NULL DEFAULT '' CHECK (length(motivo) <= 300),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (de_vinculo <> para_vinculo)
);
CREATE INDEX IF NOT EXISTS mimo_aquecimento_mensagens_fila
 ON public.mimo_aquecimento_mensagens (empresa_id, agendada_para) WHERE estado = 'agendada';
CREATE INDEX IF NOT EXISTS mimo_aquecimento_mensagens_dia
 ON public.mimo_aquecimento_mensagens (empresa_id, created_at DESC);

ALTER TABLE public.mimo_aquecimento_disparo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_aquecimento_mensagens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_aquecimento_disparo FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.mimo_aquecimento_mensagens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mimo_aquecimento_disparo TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.mimo_aquecimento_mensagens TO service_role;
