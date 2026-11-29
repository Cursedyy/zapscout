import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { conexaoMetaAdsMimo, sincronizarMetaAdsMimo } from "@/lib/mimo-meta-ads.functions";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";

export function MimoMetaConexao() {
  const client = useQueryClient();
  const consultar = useServerFn(conexaoMetaAdsMimo);
  const sincronizar = useServerFn(sincronizarMetaAdsMimo);
  const { data } = useQuery({ queryKey: ["mimo-meta-conexao"], queryFn: () => consultar() });
  const mut = useMutation({
    mutationFn: () => sincronizar(),
    onSuccess: () => void atualizarConsultasMimo(client),
  });
  const jaTentou = useRef(false);
  useEffect(() => {
    if (!data?.vencida || jaTentou.current) return;
    jaTentou.current = true;
    mut.mutate();
  }, [data?.vencida, mut]);

  if (!data) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <p role="status">
        {!data.configurada
          ? "Conexão com o Meta Ads ainda não configurada."
          : data.ultima
            ? `Meta Ads atualizado em ${new Date(data.ultima).toLocaleString("pt-BR")}.`
            : "Meta Ads conectado, ainda sem dados."}
      </p>
      {data.configurada && data.podeAtualizar && (
        <Button variant="outline" size="sm" onClick={() => mut.mutate()} disabled={mut.isPending}>
          {mut.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {mut.isPending ? "Atualizando" : "Atualizar Meta Ads"}
        </Button>
      )}
      {mut.error && (
        <p role="alert" className="text-destructive">
          {mut.error.message}
        </p>
      )}
      {mut.data && !mut.data.novas && !mut.data.atualizadas && !mut.data.sobrepostas && (
        <p>O Meta não informou anúncios nos últimos 30 dias.</p>
      )}
      {!!mut.data?.sobrepostas && (
        <p role="alert" className="text-destructive">
          {mut.data.sobrepostas} registros não foram gravados: esses dias já têm planilha em outro
          formato e o valor somaria em dobro.
        </p>
      )}
      {mut.data?.semCodigos && (
        <p role="alert" className="text-destructive">
          Os valores foram salvos sem os códigos dos anúncios. Falta aplicar a atualização do banco.
        </p>
      )}
    </div>
  );
}
