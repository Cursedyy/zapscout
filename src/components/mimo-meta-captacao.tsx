import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { captacaoMetaMimo, definirCaptacaoMetaMimo } from "@/lib/mimo-meta-ads.functions";
import { SITUACOES_META } from "@/lib/mimo-meta-campanhas-status";
import { MimoAviso, MimoRecolhivel, MimoSelo } from "./mimo-ui";

const CHAVE = ["mimo-meta-captacao"];
type Escolha = { id: string; nome: string; captar: boolean };
type Lista = Awaited<ReturnType<typeof captacaoMetaMimo>>;

/** Escolha das campanhas do Meta cujos dados entram no painel. */
export function MimoMetaCaptacao() {
  const client = useQueryClient();
  const listar = useServerFn(captacaoMetaMimo);
  const definir = useServerFn(definirCaptacaoMetaMimo);
  const [erro, setErro] = useState<string | null>(null);
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () => listar(),
    staleTime: 60_000,
  });
  // A chave muda na hora; a gravação e a atualização dos números seguem em segundo plano.
  const marcar = (id: string, captar: boolean) =>
    client.setQueryData<Lista>(CHAVE, (d) =>
      d && { ...d, campanhas: d.campanhas.map((c) => (c.id === id ? { ...c, captar } : c)) },
    );
  const mut = useMutation({
    mutationKey: CHAVE,
    mutationFn: (data: Escolha) => definir({ data }),
    onMutate: async ({ id, captar }) => {
      setErro(null);
      await client.cancelQueries({ queryKey: CHAVE });
      marcar(id, captar);
    },
    onError: (e, { id, captar }) => {
      marcar(id, !captar);
      setErro(e.message);
    },
    onSettled: () => {
      // Só revalida depois da última gravação, para uma lista antiga não desfazer a escolha.
      if (client.isMutating({ mutationKey: CHAVE }) === 1) void atualizarConsultasMimo(client);
    },
  });
  const campanhas = q.data?.campanhas ?? [];
  const ligadas = campanhas.filter((c) => c.captar).length;
  const abas = [
    { valor: "ativas", rotulo: "Ativas", itens: campanhas.filter((c) => c.situacao === "ativa") },
    { valor: "inativas", rotulo: "Inativas", itens: campanhas.filter((c) => c.situacao !== "ativa") },
  ];

  return (
    <MimoRecolhivel
      titulo={
        q.data
          ? `Campanhas captadas (${ligadas} de ${campanhas.length})`
          : "Campanhas captadas"
      }
    >
      <p className="text-muted-foreground">
        Desligue uma campanha para o painel parar de buscar os dados dela e tirá-la dos números. Isso
        não pausa o anúncio no Meta. Ao religar, os dados já guardados voltam e os últimos 30 dias são
        buscados na próxima atualização.
      </p>
      {q.isPending && <p role="status">Carregando campanhas…</p>}
      {(q.error || erro) && (
        <MimoAviso tom="erro" role="alert">
          {erro ?? q.error?.message}
        </MimoAviso>
      )}
      {q.data?.faltaBanco && (
        <MimoAviso tom="atencao">
          Falta aplicar a atualização do banco para escolher as campanhas.
        </MimoAviso>
      )}
      {q.data?.falhaMeta && (
        <MimoAviso tom="erro" role="alert">
          Não foi possível buscar a lista de campanhas no Meta.
        </MimoAviso>
      )}
      {q.data && (
        <Tabs defaultValue="ativas">
          <TabsList>
            {abas.map((aba) => (
              <TabsTrigger key={aba.valor} value={aba.valor}>
                {aba.rotulo} ({aba.itens.length})
              </TabsTrigger>
            ))}
          </TabsList>
          {abas.map((aba) => (
            <TabsContent key={aba.valor} value={aba.valor}>
              {!aba.itens.length && (
                <p className="py-3 text-muted-foreground">
                  Nenhuma campanha {aba.rotulo.toLowerCase().slice(0, -1)} no momento.
                </p>
              )}
              <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                {aba.itens.map((c) => {
                  const situacao = SITUACOES_META[c.situacao];
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-3 pr-2">
                      <div className="min-w-0 space-y-1">
                        <p className="break-words font-medium">{c.nome || `ID ${c.id}`}</p>
                        <MimoSelo tom={situacao.tom}>{situacao.rotulo}</MimoSelo>
                      </div>
                      <Switch
                        aria-label={`Captar dados da campanha ${c.nome || c.id}`}
                        checked={c.captar}
                        disabled={q.data.faltaBanco}
                        onCheckedChange={(captar) =>
                          mut.mutate({ id: c.id, nome: c.nome, captar })
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </MimoRecolhivel>
  );
}
