import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileSpreadsheet, Loader2, Network, RotateCcw, Save, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  carregarArvoreMimo,
  importarArvoreMimo,
  salvarArvoreMimo,
} from "@/lib/mimo-arvore.functions";
import { importarArquivoArvore } from "@/lib/mimo-arvore-planilha";
import { revisarImportacao, type Arvore, type LinhaArvore } from "@/lib/mimo-arvore";
import { MimoAviso, MimoCabecalho, MimoIndicador, mimoCartao } from "./mimo-ui";
import { MimoCarregando } from "./mimo-carregando";
import {
  AbaArvore,
  AbaCanais,
  AbaDiretoIndireto,
  AbaHistorico,
  AbaMatriz,
  AbaParametros,
} from "./mimo-arvore-abas";

const CHAVE = ["mimo-arvore-comercial"];
// Mesmo respiro das demais telas /mimo; mais larga porque as tabelas têm muitas colunas.
const pagina = "mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-8 md:py-8";
type Previa = { arquivo: string; dados: Arvore; revisao: ReturnType<typeof revisarImportacao> };

export function MimoArvorePage() {
  const qc = useQueryClient();
  const carregar = useServerFn(carregarArvoreMimo);
  const salvarFn = useServerFn(salvarArvoreMimo);
  const importarFn = useServerFn(importarArvoreMimo);
  const q = useQuery({ queryKey: CHAVE, queryFn: () => carregar() });
  const [rascunho, setRascunho] = useState<Arvore | null>(null);
  const [geracao, setGeracao] = useState(0);
  const [aba, setAba] = useState("arvore");
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [errosArquivo, setErrosArquivo] = useState<string[]>([]);
  const [lendo, setLendo] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  const original = q.data?.dados ?? null;
  const atual = rascunho ?? original;
  const alterado = !!rascunho && JSON.stringify(rascunho) !== JSON.stringify(original);

  useEffect(() => {
    if (!alterado) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [alterado]);

  const recomecar = async () => {
    await qc.invalidateQueries({ queryKey: CHAVE });
    setRascunho(null);
    setGeracao((g) => g + 1);
  };

  const salvar = useMutation({
    mutationFn: () =>
      salvarFn({ data: { id: q.data!.id, versao: q.data!.versao, dados: rascunho! } }),
    onSuccess: async () => {
      toast.success("Árvore Comercial salva.");
      await recomecar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });
  const importar = useMutation({
    mutationFn: (p: Previa) =>
      importarFn({
        data: { id: q.data!.id, versao: q.data!.versao, arquivo: p.arquivo, dados: p.dados },
      }),
    onSuccess: async () => {
      toast.success("Planilha importada.");
      setPrevia(null);
      await recomecar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível importar."),
  });

  const escolherArquivo = async (f: File | undefined) => {
    if (!f) return;
    setLendo(true);
    setErrosArquivo([]);
    try {
      const r = await importarArquivoArvore(f);
      if (!r.dados) setErrosArquivo(r.erros);
      else
        setPrevia({
          arquivo: f.name,
          dados: r.dados,
          revisao: revisarImportacao(r.dados, original),
        });
    } finally {
      setLendo(false);
      if (arquivo.current) arquivo.current.value = "";
    }
  };

  const mudar = (f: (a: Arvore) => Arvore) => setRascunho((r) => f(r ?? original!));
  const mudarLinha = (l: LinhaArvore, m: Partial<LinhaArvore>) =>
    mudar((a) => ({
      ...a,
      linhas: a.linhas.map((x) =>
        x.codigo === l.codigo && x.canal === l.canal ? { ...x, ...m } : x,
      ),
    }));

  if (q.isPending) return <MimoCarregando />;
  if (q.isError)
    return (
      <div className={pagina}>
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error
            ? q.error.message
            : "Não foi possível carregar a Árvore Comercial."}
        </MimoAviso>
      </div>
    );

  const ocupado = salvar.isPending || importar.isPending;
  const botaoImportar = (
    <>
      <input
        ref={arquivo}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        aria-label="Planilha da Árvore Comercial"
        onChange={(e) => void escolherArquivo(e.target.files?.[0])}
      />
      <Button
        variant={atual ? "outline" : "default"}
        disabled={lendo || ocupado || alterado}
        title={alterado ? "Salve ou descarte as alterações antes de importar" : undefined}
        onClick={() => arquivo.current?.click()}
      >
        {lendo ? <Loader2 className="motion-safe:animate-spin" /> : <Upload />}
        Importar planilha
      </Button>
    </>
  );

  return (
    <section className={pagina}>
      <MimoCabecalho
        faixa="Comercial"
        titulo="Árvore Comercial"
        icon={Network}
        descricao="Preço, custos variáveis e margem da MiMo por produto e canal, até o preço ao consumidor."
      >
        {alterado && (
          <>
            <Button
              variant="ghost"
              disabled={ocupado}
              onClick={() => {
                setRascunho(null);
                setGeracao((g) => g + 1);
              }}
            >
              <RotateCcw />
              Descartar
            </Button>
            <Button disabled={ocupado} onClick={() => salvar.mutate()}>
              {salvar.isPending ? <Loader2 className="motion-safe:animate-spin" /> : <Save />}
              Salvar alterações
            </Button>
          </>
        )}
        {botaoImportar}
      </MimoCabecalho>

      {errosArquivo.length > 0 && (
        <MimoAviso tom="erro" role="alert">
          <strong>Não foi possível importar a planilha.</strong>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {errosArquivo.slice(0, 8).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </MimoAviso>
      )}

      {!atual ? (
        <section className={`${mimoCartao} grid justify-items-start gap-3`}>
          <FileSpreadsheet aria-hidden="true" className="size-8 text-primary" />
          <h2 className="text-lg">Comece importando a planilha</h2>
          <p className="max-w-xl text-sm text-muted-foreground">
            Use o modelo <strong>Arvore_Comercial_MiMo.xlsx</strong> (abas ARVORE COMERCIAL,
            PARAMETROS CANAL e FORMAÇÃO POR CANAL). Você confere uma prévia antes de gravar; depois
            dá para editar tudo aqui no painel.
          </p>
          {q.data.legado && (
            <p className="max-w-xl text-sm text-muted-foreground">
              A base anterior (modelo antigo, com volumes e políticas) continua guardada no
              histórico.
            </p>
          )}
        </section>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {atual.nome} · versão {q.data.versao}
            {q.data.atualizadoEm &&
              ` · atualizada em ${new Date(q.data.atualizadoEm).toLocaleString("pt-BR")}`}
            {alterado && <strong className="ml-2 text-foreground">· alterações não salvas</strong>}
          </p>
          <Tabs value={aba} onValueChange={setAba}>
            <TabsList className="h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="arvore">Árvore</TabsTrigger>
              <TabsTrigger value="parametros">Parâmetros por canal</TabsTrigger>
              <TabsTrigger value="direto">Direto × Indireto</TabsTrigger>
              <TabsTrigger value="canais">Comparar canais</TabsTrigger>
              <TabsTrigger value="matriz">Matriz de preços</TabsTrigger>
              <TabsTrigger value="historico">Histórico</TabsTrigger>
            </TabsList>
            <TabsContent value="arvore" className="mt-5">
              <AbaArvore key={geracao} a={atual} editavel={!ocupado} aoMudarLinha={mudarLinha} />
            </TabsContent>
            <TabsContent value="parametros" className="mt-5">
              <AbaParametros
                key={geracao}
                a={atual}
                editavel={!ocupado}
                aoMudar={(canal, campo, valor) =>
                  mudar((a) => ({
                    ...a,
                    canais: a.canais.map((p) => (p.canal === canal ? { ...p, [campo]: valor } : p)),
                  }))
                }
              />
            </TabsContent>
            <TabsContent value="direto" className="mt-5">
              <AbaDiretoIndireto
                key={geracao}
                a={atual}
                editavel={!ocupado}
                aoMudarFormacao={(f) => mudar((a) => ({ ...a, formacao: { ...a.formacao, ...f } }))}
              />
            </TabsContent>
            <TabsContent value="canais" className="mt-5">
              <AbaCanais a={atual} />
            </TabsContent>
            <TabsContent value="matriz" className="mt-5">
              <AbaMatriz a={atual} />
            </TabsContent>
            <TabsContent value="historico" className="mt-5">
              <AbaHistorico historico={q.data.historico} />
            </TabsContent>
          </Tabs>
        </>
      )}

      <Dialog open={!!previa} onOpenChange={(v) => !v && !importar.isPending && setPrevia(null)}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Conferir importação</DialogTitle>
            <DialogDescription>
              {previa?.arquivo}. Nada é gravado até você confirmar.
            </DialogDescription>
          </DialogHeader>
          {previa && (
            <div className="space-y-4 text-sm">
              <dl className="grid grid-cols-2 gap-3">
                <MimoIndicador rotulo="Produtos" valor={previa.revisao.produtos} />
                <MimoIndicador rotulo="Linhas produto × canal" valor={previa.revisao.linhas} />
                <MimoIndicador
                  rotulo={original ? "Novas · alteradas" : "Linhas novas"}
                  valor={
                    original
                      ? `${previa.revisao.novas} · ${previa.revisao.alteradas}`
                      : previa.revisao.novas
                  }
                />
                <MimoIndicador
                  rotulo="Canais com % alterado"
                  valor={previa.revisao.canaisAlterados}
                />
              </dl>
              {previa.revisao.removidas > 0 && (
                <MimoAviso tom="atencao">
                  {previa.revisao.removidas} linha(s) da base atual não estão na planilha e serão
                  removidas da árvore (continuam no histórico).
                </MimoAviso>
              )}
              {previa.revisao.avisos.length > 0 && (
                <MimoAviso tom="atencao">
                  <ul className="list-disc space-y-1 pl-5">
                    {previa.revisao.avisos.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </MimoAviso>
              )}
              {q.data.legado && (
                <p className="text-muted-foreground">
                  A base do modelo antigo será substituída e ficará no histórico.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={importar.isPending} onClick={() => setPrevia(null)}>
              Cancelar
            </Button>
            <Button disabled={importar.isPending} onClick={() => previa && importar.mutate(previa)}>
              {importar.isPending && <Loader2 className="motion-safe:animate-spin" />}
              Confirmar importação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
