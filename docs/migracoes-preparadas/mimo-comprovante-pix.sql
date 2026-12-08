-- Prepared only. Apply through the Lovable SQL editor after a verified backup.
-- MiMo: bucket privado dos comprovantes de Pix do pedido. Idempotente.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mimo-comprovante-pix', 'mimo-comprovante-pix', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Nenhum acesso direto do navegador: o servidor emite URLs assinadas depois de conferir o pedido.
DROP POLICY IF EXISTS mimo_comprovante_pix_storage_privado ON storage.objects;
CREATE POLICY mimo_comprovante_pix_storage_privado ON storage.objects AS RESTRICTIVE FOR ALL
  TO anon, authenticated
  USING (bucket_id <> 'mimo-comprovante-pix') WITH CHECK (bucket_id <> 'mimo-comprovante-pix');
