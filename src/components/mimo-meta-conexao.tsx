import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { conexaoMetaAdsMimo, sincronizarMetaAdsMimo } from "@/lib/mimo-meta-ads.functions";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { cn } from "@/lib/utils";
import { MimoMetaCaptacao } from "./mimo-meta-captacao";
import { MimoAviso, MimoSelo, mimoCartao } from "./mimo-ui";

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
    <div className={cn(mimoCartao, "space-y-3 text-sm")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <MimoSelo tom={data.configurada ? "ativo" : "atencao"}>
            {data.configurada ? "Meta Ads conectado" : "Meta Ads não conectado"}
          </MimoSelo>
          <p role="status" className="text-muted-foreground">
            {!data.configurada
              ? "Conexão com o Meta Ads ainda não configurada."
              : data.ultima
                ? `Meta Ads atualizado em ${new Date(data.ultima).toLocaleString("pt-BR")}.`
                : "Meta Ads conectado, ainda sem dados."}
          </p>
        </div>
        {data.configurada && data.podeAtualizar && (
          <Button variant="outline" size="sm" onClick={() => mut.mutate()} disabled={mut.isPending}>
            {mut.isPending ? (
              <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {mut.isPending ? "Atualizando" : "Atualizar Meta Ads"}
          </Button>
        )}
      </div>
      {data.configurada && data.podeAtualizar && <MimoMetaCaptacao />}
      {mut.error && (
        <MimoAviso tom="erro" role="alert">
          {mut.error.message}
        </MimoAviso>
      )}
      {mut.data && !mut.data.novas && !mut.data.atualizadas && !mut.data.sobrepostas && (
        <p className="text-muted-foreground">Nenhum dado das campanhas captadas nos últimos 30 dias.</p>
      )}
      {!!mut.data?.sobrepostas && (
        <MimoAviso tom="erro" role="alert">
          {mut.data.sobrepostas} registros não foram gravados: esses dias já têm planilha em outro
          formato e o valor somaria em dobro.
        </MimoAviso>
      )}
      {mut.data?.semCodigos && (
        <MimoAviso tom="erro" role="alert">
          Os valores foram salvos sem os códigos dos anúncios. Falta aplicar a atualização do banco.
        </MimoAviso>
      )}
    </div>
  );
}
