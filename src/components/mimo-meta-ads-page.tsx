import { useRef, useState } from "react";
import { useSuspenseQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { importacoesMetaOptions } from "@/lib/mimo-meta-ads.queries";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Loader2, Upload, X, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { importarMetaAdsMimo } from "@/lib/mimo-meta-ads.functions";
import {
  analisarCsvMeta,
  META_MAX_BYTES,
  ROTULOS_CAMPO,
  type ResultadoMeta,
} from "@/lib/mimo-meta-ads";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { MimoCodigosCampanha } from "./mimo-codigos-campanha";
import { MimoMetaConexao } from "./mimo-meta-conexao";
import { MimoMetaConversoes } from "./mimo-meta-conversoes";
import {
  MimoAviso,
  MimoCabecalho,
  MimoIndicador,
  MimoRecolhivel,
  MimoSelo,
  mimoCartao,
} from "./mimo-ui";

export { importacoesMetaOptions } from "@/lib/mimo-meta-ads.queries";
const brl = (v: number | null) =>
  v === null ? "vazio" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (v: number | null) => (v === null ? "vazio" : v.toLocaleString("pt-BR"));
const dia = (v: string | null) => (v ? v.split("-").reverse().join("/") : "—");
const tabela = "overflow-x-auto rounded-2xl border border-border bg-card";

export function MimoMetaAdsPage() {
  const { data } = useSuspenseQuery(importacoesMetaOptions);
  const client = useQueryClient();
  const importar = useServerFn(importarMetaAdsMimo);
  const input = useRef<HTMLInputElement>(null);
  const leitura = useRef(0);
  const [arquivo, setArquivo] = useState<{ nome: string; texto: string; r: ResultadoMeta } | null>(
    null,
  );
  const [erroArquivo, setErroArquivo] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: () => importar({ data: { nome: arquivo!.nome, texto: arquivo!.texto } }),
    onSuccess: (res) => {
      toast.success(`Importação concluída: ${res.novas} novas, ${res.atualizadas} atualizadas.`);
      setArquivo(null);
      void atualizarConsultasMimo(client);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível importar."),
  });
  async function escolher(f: File | undefined) {
    const tentativa = ++leitura.current;
    setErroArquivo(null);
    setArquivo(null);
    if (!f) return;
    if (!/\.csv$/i.test(f.name))
      return setErroArquivo("Escolha um arquivo .csv exportado do Gerenciador de Anúncios.");
    if (f.size > META_MAX_BYTES) return setErroArquivo("O arquivo passa de 2 MB.");
    let texto: string;
    try {
      texto = await f.text();
    } catch {
      if (tentativa === leitura.current)
        setErroArquivo("Não foi possível ler o arquivo. Escolha o CSV novamente.");
      return;
    }
    if (tentativa !== leitura.current) return;
    const r = analisarCsvMeta(texto);
    if (r.erroGeral && !r.validas.length && !r.erros.length) return setErroArquivo(r.erroGeral);
    setArquivo({ nome: f.name, texto, r });
  }
  function cancelar() {
    leitura.current++;
    setArquivo(null);
    setErroArquivo(null);
    if (input.current) input.current.value = "";
  }
  const r = arquivo?.r;

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa="Marketing"
        titulo="Meta Ads"
        icon={Upload}
        descricao={
          'Envie o CSV exportado do Gerenciador de Anúncios. Os números ficam separados do CRM: os "leads" do Meta são o que o Meta informou, não leads qualificados nem vendas.'
        }
      />
      <MimoMetaConexao />
      <MimoMetaConversoes />

      {data.podeImportar ? (
        <div className={cn(mimoCartao, "space-y-3")}>
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            className="peer sr-only"
            id="csv-meta"
            onChange={(e) => void escolher(e.target.files?.[0])}
          />
          <Button
            asChild
            variant="outline"
            className="peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
          >
            <label htmlFor="csv-meta" className="cursor-pointer">
              <FileUp />
              Escolher arquivo CSV
            </label>
          </Button>
          {erroArquivo && (
            <MimoAviso tom="erro" role="alert">
              {erroArquivo}
            </MimoAviso>
          )}
        </div>
      ) : (
        <MimoAviso>
          Somente administração, gestão e marketing podem importar. Você pode consultar o histórico
          abaixo.
        </MimoAviso>
      )}

      {arquivo && r && (
        <div className={cn(mimoCartao, "space-y-5")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="min-w-0 break-words text-lg">Prévia: {arquivo.nome}</h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={cancelar} disabled={mut.isPending}>
                <X />
                Cancelar
              </Button>
              <Button onClick={() => mut.mutate()} disabled={mut.isPending || !r.validas.length}>
                {mut.isPending ? (
                  <Loader2 className="motion-safe:animate-spin" />
                ) : (
                  <CheckCircle2 />
                )}
                Confirmar importação
              </Button>
            </div>
          </div>
          {r.erroGeral && (
            <MimoAviso tom="erro" role="alert">
              {r.erroGeral}
            </MimoAviso>
          )}
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ["Linhas no arquivo", r.total],
                ["Válidas", r.validas.length],
                ["Com erro", r.erros.length],
                ["Duplicadas no arquivo", r.duplicadas],
                ["Período", r.periodo ? `${dia(r.periodo.inicio)} a ${dia(r.periodo.fim)}` : "—"],
                ["Investimento", brl(r.somas.investimento)],
              ] as const
            ).map(([k, v]) => (
              <MimoIndicador key={k} rotulo={k} valor={v} />
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            Colunas reconhecidas:{" "}
            {Object.entries(r.colunas)
              .map(([c, n]) => `${ROTULOS_CAMPO[c as keyof typeof ROTULOS_CAMPO]} ("${n}")`)
              .join(", ") || "nenhuma"}
            .
            {r.ausentes.length > 0 && (
              <>
                {" "}
                Não encontradas no arquivo (ficarão <strong>vazias, não zero</strong>):{" "}
                {r.ausentes.map((c) => ROTULOS_CAMPO[c]).join(", ")}.
              </>
            )}{" "}
            Se um dia/campanha/conjunto/anúncio já foi importado antes, os valores serão{" "}
            <strong>substituídos</strong>, nunca somados.
          </p>
          {r.erros.length > 0 && (
            <MimoRecolhivel titulo={`${r.erros.length} linha(s) não serão importadas`}>
              <ul className="max-h-48 space-y-1 overflow-auto">
                {r.erros.slice(0, 200).map((e) => (
                  <li key={e.linha}>
                    Linha {e.linha}: {e.motivo}
                  </li>
                ))}
              </ul>
            </MimoRecolhivel>
          )}
          <div className={tabela}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Campanha</TableHead>
                  <TableHead>Conjunto</TableHead>
                  <TableHead>Anúncio</TableHead>
                  <TableHead>Investimento</TableHead>
                  <TableHead>Impressões</TableHead>
                  <TableHead>Alcance</TableHead>
                  <TableHead>Cliques</TableHead>
                  <TableHead>Leads (Meta)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.validas.slice(0, 50).map((l) => (
                  <TableRow key={l.chave}>
                    <TableCell className="whitespace-nowrap">
                      {dia(l.data_inicio)}
                      {l.data_fim !== l.data_inicio && ` a ${dia(l.data_fim)}`}
                    </TableCell>
                    <TableCell>{l.campanha}</TableCell>
                    <TableCell>{l.conjunto || "—"}</TableCell>
                    <TableCell>{l.anuncio || "—"}</TableCell>
                    <TableCell>{brl(l.investimento)}</TableCell>
                    <TableCell>{int(l.impressoes)}</TableCell>
                    <TableCell>{int(l.alcance)}</TableCell>
                    <TableCell>{int(l.cliques)}</TableCell>
                    <TableCell>{int(l.leads_meta)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {r.validas.length > 50 && (
            <p className="text-xs text-muted-foreground">
              Mostrando 50 de {r.validas.length} linhas válidas.
            </p>
          )}
        </div>
      )}

      <MimoCodigosCampanha />

      <div className="space-y-3">
        <h2 className="text-lg">Histórico de importações</h2>
        <div className={tabela}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quando</TableHead>
                <TableHead>Arquivo</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead>Período</TableHead>
                <TableHead>Registros</TableHead>
                <TableHead>Erros</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.itens.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="whitespace-nowrap">
                    {new Date(i.created_at).toLocaleString("pt-BR")}
                  </TableCell>
                  <TableCell>{i.arquivo_nome}</TableCell>
                  <TableCell>{i.responsavel}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {dia(i.periodo_inicio)} a {dia(i.periodo_fim)}
                  </TableCell>
                  <TableCell>
                    {i.linhas_novas} novos · {i.linhas_atualizadas} atualizados
                  </TableCell>
                  <TableCell>
                    {i.linhas_com_erro ? (
                      <MimoSelo tom="atencao">{i.linhas_com_erro}</MimoSelo>
                    ) : (
                      "0"
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {!data.itens.length && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    Nenhuma importação ainda.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </section>
  );
}
