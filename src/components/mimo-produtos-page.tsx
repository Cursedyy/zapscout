import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { PackagePlus } from "lucide-react";
import { ConfigTira } from "@/components/mimo-tira-config";
import { MimoAviso, MimoCabecalho } from "@/components/mimo-ui";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { tiraOptions } from "@/lib/mimo-tira.queries";

/** Product registration shortcut: the same catalog used by the Tira-pedido, saved directly. */
export function MimoProdutosPage() {
  const { data: contexto } = useSuspenseQuery(tiraOptions);
  const client = useQueryClient();
  return (
    <section className="min-h-dvh bg-background px-4 py-6 text-foreground md:px-8 md:py-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <MimoCabecalho
          faixa="Pedidos e entregas"
          titulo="Produtos MiMo"
          icon={PackagePlus}
          descricao="Cadastre novos produtos ou edite os existentes. O produto salvo aparece no Tira-pedido; para vender, marque como ativo com preço, unidade e peso confirmados."
        />
        {!contexto.disponivel && (
          <MimoAviso tom="atencao">
            A gravação do catálogo está aguardando liberação segura. Você pode revisar os produtos,
            mas ainda não salvar.
          </MimoAviso>
        )}
        <ConfigTira
          key={contexto.configVersao ?? "padrao"}
          contexto={contexto}
          area="catalogo"
          cadastroDireto
          refresh={() => void atualizarConsultasMimo(client)}
        />
      </div>
    </section>
  );
}
