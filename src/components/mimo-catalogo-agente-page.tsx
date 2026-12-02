import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BookOpen, ExternalLink, Loader2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MimoAviso,
  MimoCabecalho,
  MimoRecolhivel,
  MimoSelo,
  mimoCartao,
} from "@/components/mimo-ui";
import { supabase } from "@/integrations/supabase/client";
import {
  ativarCatalogoMimo,
  carregarCatalogoAgenteMimo,
  LIMITE_CATALOGO_BYTES,
  prepararEnvioCatalogoMimo,
} from "@/lib/mimo-catalogo-agente.functions";

const data = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function MimoCatalogoAgentePage() {
  const client = useQueryClient();
  const carregar = useServerFn(carregarCatalogoAgenteMimo);
  const preparar = useServerFn(prepararEnvioCatalogoMimo);
  const ativar = useServerFn(ativarCatalogoMimo);
  const q = useQuery({ queryKey: ["mimo-catalogo-agente"], queryFn: () => carregar() });
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [nome, setNome] = useState("Catálogo de produtos MiMo");
  const [aviso, setAviso] = useState("");
  const envio = useMutation({
    mutationFn: async () => {
      if (!arquivo) throw Error("Escolha o PDF do catálogo.");
      if (arquivo.type && arquivo.type !== "application/pdf")
        throw Error("Envie o catálogo em PDF.");
      if (arquivo.size > LIMITE_CATALOGO_BYTES) throw Error("O PDF precisa ter até 50 MB.");
      const p = await preparar({ data: { tamanho: arquivo.size } });
      const up = await supabase.storage
        .from("mimo-agente-materiais")
        .uploadToSignedUrl(p.path, p.token, arquivo, { contentType: "application/pdf" });
      if (up.error) throw Error("Não foi possível enviar o arquivo. Tente novamente.");
      await ativar({ data: { id: p.id, nome } });
    },
    onSuccess: () => {
      setArquivo(null);
      setAviso("Catálogo publicado. O agente já envia esta versão a quem pedir o catálogo.");
      void client.invalidateQueries({ queryKey: ["mimo-catalogo-agente"] });
    },
    onError: (e) =>
      setAviso(e instanceof Error ? e.message : "Não foi possível publicar o catálogo."),
  });

  return (
    <section className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa="Marketing"
        titulo="Catálogo do agente"
        icon={BookOpen}
        descricao="Este é o PDF que o agente de atendimento envia no WhatsApp quando um lead pede o catálogo. Ao publicar um novo, ele substitui o atual na hora; os anteriores ficam guardados no histórico."
      />

      <article className={cn(mimoCartao, "space-y-3")}>
        <div className="flex flex-wrap items-center gap-2">
          <BookOpen aria-hidden="true" className="size-5 text-primary" />
          <h2 className="text-lg">Catálogo em uso</h2>
          {q.isSuccess && (
            <MimoSelo tom={q.data.atual ? "ativo" : "atencao"}>
              {q.data.atual ? "Publicado" : "Sem catálogo"}
            </MimoSelo>
          )}
        </div>
        {q.isPending ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            Carregando…
          </p>
        ) : q.isError ? (
          <MimoAviso tom="erro" role="alert">
            Não foi possível carregar o catálogo.
          </MimoAviso>
        ) : q.data.atual ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="break-words font-medium">{q.data.atual.nome}</p>
              <p className="text-xs text-muted-foreground">
                Publicado em {data(q.data.atual.enviadoEm)}
              </p>
            </div>
            {q.data.atual.url && (
              <Button variant="outline" size="sm" asChild>
                <a href={q.data.atual.url} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  Abrir PDF
                </a>
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Nenhum catálogo publicado. Enquanto isso, pedidos de catálogo vão para a equipe.
          </p>
        )}
      </article>

      <form
        className={cn(mimoCartao, "space-y-4")}
        onSubmit={(e) => {
          e.preventDefault();
          setAviso("");
          envio.mutate();
        }}
      >
        <div className="flex items-center gap-2">
          <Upload aria-hidden="true" className="size-5 text-primary" />
          <h2 className="text-lg">Publicar novo catálogo</h2>
        </div>
        <label className="grid gap-1.5 text-sm">
          Nome do arquivo para o cliente
          <Input value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </label>
        <label className="grid gap-1.5 text-sm">
          PDF do catálogo (até 50 MB)
          <Input
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
          />
        </label>
        {arquivo && arquivo.size > 16 * 1024 * 1024 && (
          <MimoAviso tom="atencao">
            Arquivo de {(arquivo.size / 1024 / 1024).toFixed(1)} MB. Ele funciona, mas um PDF mais
            leve abre mais rápido no celular do cliente.
          </MimoAviso>
        )}
        <Button type="submit" disabled={!arquivo || !nome.trim() || envio.isPending}>
          {envio.isPending ? "Enviando…" : "Publicar catálogo"}
        </Button>
        {aviso && <MimoAviso tom={envio.isError ? "erro" : "ativo"}>{aviso}</MimoAviso>}
      </form>

      {!!q.data?.anteriores.length && (
        <MimoRecolhivel titulo="Versões anteriores">
          <ul className="divide-y divide-border">
            {q.data.anteriores.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0 break-words">{m.nome}</span>
                <span className="text-muted-foreground">{data(m.enviadoEm)}</span>
              </li>
            ))}
          </ul>
        </MimoRecolhivel>
      )}
    </section>
  );
}
