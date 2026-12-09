import { useEffect, useState } from "react";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, CheckCheck, Copy, Download, Eye, Film, ImageIcon, ImageUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoAviso, MimoCabecalho, MimoSelo, mimoCartao } from "@/components/mimo-ui";
import { baixarDesenhoMimo, listarDesenhosMimo } from "@/lib/mimo-campanha-desenhos.functions";

const linkCampanha = "https://zapscout.com.br/campanha-desenhos";
const formatoData = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const formatoTamanho = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
type Cursor = { id: string; recebido_em: string } | null;
/** Envios marcados como "já vi", guardados neste navegador. */
export const CHAVE_DESENHOS_VISTOS = "mimo:campanha-desenhos:vistos";

function lerVistos(): Set<string> {
  try {
    const salvo: unknown = JSON.parse(localStorage.getItem(CHAVE_DESENHOS_VISTOS) ?? "[]");
    return new Set(Array.isArray(salvo) ? salvo.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

type Visualizacao = { id: string; instagram: string; video: boolean; url?: string; erro?: boolean };

export function MimoCampanhaDesenhosPage() {
  const listar = useServerFn(listarDesenhosMimo);
  const baixar = useServerFn(baixarDesenhoMimo);
  const [aviso, setAviso] = useState("");
  const [vendo, setVendo] = useState<Visualizacao | null>(null);
  const [vistos, setVistos] = useState<Set<string>>(() => new Set());
  useEffect(() => setVistos(lerVistos()), []);

  function alternarVisto(id: string) {
    setVistos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      try {
        localStorage.setItem(CHAVE_DESENHOS_VISTOS, JSON.stringify([...novo]));
      } catch {
        // Sem armazenamento local: a marcação vale só até recarregar a página.
      }
      return novo;
    });
  }
  const lista = useInfiniteQuery({
    queryKey: ["mimo", "campanha-desenhos"],
    queryFn: ({ pageParam }) => listar({ data: { cursor: pageParam } }),
    initialPageParam: null as Cursor,
    getNextPageParam: (pagina) => pagina.proximo,
  });
  const download = useMutation({
    mutationFn: (id: string) => baixar({ data: { id, modo: "baixar" } }),
    onSuccess: (url) => {
      const link = document.createElement("a");
      link.href = url;
      link.referrerPolicy = "no-referrer";
      link.click();
    },
  });
  const envios = lista.data?.pages.flatMap((pagina) => pagina.envios) ?? [];
  const totalVistos = envios.filter((envio) => vistos.has(envio.id)).length;

  async function ver(envio: { id: string; instagram: string; mime: string }) {
    const atual = {
      id: envio.id,
      instagram: envio.instagram,
      video: envio.mime.startsWith("video/"),
    };
    setVendo(atual);
    try {
      const url = await baixar({ data: { id: envio.id, modo: "ver" } });
      setVendo((v) => (v?.id === atual.id ? { ...atual, url } : v));
    } catch {
      setVendo((v) => (v?.id === atual.id ? { ...atual, erro: true } : v));
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(linkCampanha);
      setAviso("Link copiado.");
    } catch {
      setAviso("Selecione o link no campo acima para copiar.");
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 p-4 pb-24 md:p-8 md:pb-24">
      <MimoCabecalho
        faixa="Marketing"
        titulo="Campanha de desenhos"
        icon={ImageUp}
        descricao="Fotos e vídeos enviados pelos participantes do Instagram."
      />
      <div className={cn(mimoCartao, "space-y-3")}>
        <label htmlFor="link-campanha-desenhos" className="text-sm font-medium">
          Link para compartilhar no Instagram
        </label>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <Input id="link-campanha-desenhos" value={linkCampanha} readOnly />
          <Button variant="outline" onClick={() => void copiar()}>
            <Copy /> Copiar link
          </Button>
        </div>
        {aviso && <MimoAviso tom="ativo">{aviso}</MimoAviso>}
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg">Envios recebidos</h2>
          {envios.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {totalVistos} de {envios.length} {envios.length === 1 ? "visto" : "vistos"}
            </p>
          )}
        </div>
        {lista.isPending && <MimoCarregando />}
        {lista.isError && (
          <div className={cn(mimoCartao, "flex flex-wrap items-center gap-3")}>
            <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar os envios.
            </p>
            <Button size="sm" variant="outline" onClick={() => void lista.refetch()}>
              Tentar novamente
            </Button>
          </div>
        )}
        {lista.isSuccess && !envios.length && (
          <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
            <div className="max-w-md">
              <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                <ImageUp aria-hidden="true" className="size-6" />
              </div>
              <p className="text-sm text-muted-foreground">Nenhum desenho recebido até agora.</p>
            </div>
          </div>
        )}
        {download.isError && (
          <MimoAviso tom="erro" role="alert">
            Não foi possível baixar o arquivo. Tente novamente.
          </MimoAviso>
        )}
        {envios.length > 0 && (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
            {envios.map((envio) => {
              const video = envio.mime.startsWith("video/");
              const Icone = video ? Film : ImageIcon;
              const visto = vistos.has(envio.id);
              return (
                <li
                  key={envio.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 px-5 py-3",
                    visto && "bg-muted/40",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
                      <Icone aria-hidden="true" className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <a
                        className="block truncate rounded-sm text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        href={`https://www.instagram.com/${envio.instagram}/`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        @{envio.instagram}
                      </a>
                      <p className="text-xs text-muted-foreground">
                        {formatoTamanho.format(envio.tamanho / 1024 / 1024)} MB
                        {envio.recebido_em &&
                          ` · ${formatoData.format(new Date(envio.recebido_em))}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <MimoSelo>{video ? "Vídeo" : "Foto"}</MimoSelo>
                    <Button
                      size="sm"
                      variant={visto ? "secondary" : "outline"}
                      aria-pressed={visto}
                      aria-label={
                        visto
                          ? `Desmarcar envio de @${envio.instagram} como visto`
                          : `Marcar envio de @${envio.instagram} como visto`
                      }
                      title={visto ? "Clique para desmarcar" : undefined}
                      onClick={() => alternarVisto(envio.id)}
                    >
                      {visto ? <CheckCheck /> : <Check />} {visto ? "Visto" : "Já vi"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Ver envio de @${envio.instagram}`}
                      onClick={() => void ver(envio)}
                    >
                      <Eye /> Ver
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={download.isPending}
                      aria-label={`Baixar envio de @${envio.instagram}`}
                      onClick={() => download.mutate(envio.id)}
                    >
                      <Download /> Baixar
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {lista.hasNextPage && (
          <Button
            variant="outline"
            disabled={lista.isFetchingNextPage}
            onClick={() => void lista.fetchNextPage()}
          >
            {lista.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
          </Button>
        )}
      </div>
      <Dialog open={vendo !== null} onOpenChange={(aberto) => !aberto && setVendo(null)}>
        <DialogContent className="max-w-[min(64rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Envio de @{vendo?.instagram}</DialogTitle>
            <DialogDescription>
              {vendo?.video ? "Vídeo" : "Desenho"} enviado na campanha.
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-48 place-items-center overflow-hidden rounded-xl bg-muted/40">
            {vendo?.erro ? (
              <p role="alert" className="p-6 text-sm text-destructive">
                Não foi possível abrir o arquivo. Tente novamente.
              </p>
            ) : !vendo?.url ? (
              <MimoCarregando />
            ) : vendo.video ? (
              <video src={vendo.url} controls className="max-h-[75vh] w-full" />
            ) : (
              <img
                src={vendo.url}
                alt={`Desenho enviado por @${vendo.instagram}`}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain"
              />
            )}
          </div>
          {vendo && (
            <div className="flex justify-end gap-2">
              <Button
                variant={vistos.has(vendo.id) ? "secondary" : "outline"}
                aria-pressed={vistos.has(vendo.id)}
                onClick={() => alternarVisto(vendo.id)}
              >
                {vistos.has(vendo.id) ? <CheckCheck /> : <Check />}{" "}
                {vistos.has(vendo.id) ? "Visto" : "Já vi"}
              </Button>
              <Button
                variant="outline"
                disabled={download.isPending}
                onClick={() => download.mutate(vendo.id)}
              >
                <Download /> Baixar
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
