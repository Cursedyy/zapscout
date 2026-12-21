import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, RefreshCw, ShoppingCart, Store } from "lucide-react";
import { listarCarrinhosMimo, sincronizarCarrinhosMimo } from "@/lib/mimo-carrinhos.functions";
import { conectarNuvemshopMimo } from "@/lib/mimo-nuvemshop-oauth.functions";
import { preverLembreteMimo } from "@/lib/mimo-carrinhos-recuperacao";
import { cn } from "@/lib/utils";
import { MimoCarrinhosMensagens } from "./mimo-carrinhos-mensagens";
import { MimoRecuperacaoResumo } from "./mimo-carrinhos-recuperacao-resumo";
import { MimoCarrinhoEnvioManual } from "./mimo-carrinhos-envio-manual";
import { MimoEmailResumo, MimoEmailEnvioManual } from "./mimo-carrinhos-email";
import { Button } from "./ui/button";
import { MimoCarregando } from "./mimo-carregando";
import { MimoAviso, MimoCabecalho, MimoRecolhivel, MimoSelo, mimoCartao } from "./mimo-ui";
const POR_PAGINA = 30;
const COMO_FUNCIONA = [
  "O cliente deixa produtos no carrinho da loja",
  "Duas horas depois, enviamos um lembrete com cupom",
  "Se a compra acontecer, ela aparece aqui",
];
const moeda = (v: number, currency: string) =>
  (v / 100).toLocaleString("pt-BR", { style: "currency", currency });
const falhasConexao: Record<string, string> = {
  reserva_indisponivel:
    "A conexão falhou e não foi possível liberar a tentativa no banco. Aguarde a expiração da reserva antes de tentar novamente.",
  rede_provedor:
    "O servidor não conseguiu abrir a conexão com a Nuvemshop. É necessário verificar a saída de rede da hospedagem.",
  tempo_provedor:
    "A Nuvemshop não respondeu dentro do prazo para autorizar. Tente uma nova conexão mais tarde.",
  bloqueio_provedor:
    "A Nuvemshop bloqueou a requisição do servidor (HTTP 403). A comunicação da hospedagem com o provedor precisa ser revisada.",
  limite_provedor:
    "A Nuvemshop limitou as requisições (HTTP 429). Aguarde antes de iniciar uma nova conexão.",
  redirecionamento_provedor:
    "O endpoint da Nuvemshop redirecionou para um destino inesperado. A conexão foi interrompida para proteger as credenciais.",
  navegador:
    "A autorização não corresponde a este navegador. Inicie novamente aqui e conclua no mesmo navegador.",
  estado_expirado: "A autorização expirou ou já foi utilizada. Inicie uma nova conexão nesta tela.",
  codigo_recusado:
    "A Nuvemshop recusou a troca do código. Confira o App ID e o Client Secret na hospedagem e tente uma nova autorização.",
  provedor_indisponivel:
    "Não foi possível comunicar com a Nuvemshop para concluir a autorização. Tente novamente mais tarde.",
  resposta_invalida:
    "A Nuvemshop retornou uma resposta de autorização inesperada. A integração precisa ser revisada.",
  loja_divergente:
    "A loja autorizada é diferente da loja configurada na integração. Confira o ID da loja na hospedagem e a conta utilizada.",
  permissao_pedidos:
    "O aplicativo não recebeu permissão para ler pedidos. Confira o escopo de leitura de pedidos no aplicativo Nuvemshop.",
  gravar_credencial:
    "A autorização chegou ao servidor, mas não foi possível salvar a conexão. A configuração do banco e o acesso de gestão precisam ser revisados.",
  falha_interna:
    "O servidor não conseguiu finalizar a conexão. A configuração da integração precisa ser revisada.",
};
export function MimoCarrinhosPage() {
  const [pagina, setPagina] = useState(0);
  const [resultadoConexao, setResultadoConexao] = useState<string | null>(null);
  const [motivoConexao, setMotivoConexao] = useState<string | null>(null);
  useEffect(() => {
    setMotivoConexao(new URLSearchParams(window.location.search).get("motivo"));
    setResultadoConexao(new URLSearchParams(window.location.search).get("conexao"));
  }, []);
  const conectar = useServerFn(conectarNuvemshopMimo);
  const conexao = useMutation({
    mutationFn: () => conectar(),
    onSuccess: ({ url }) => {
      window.location.assign(url);
    },
  });
  const listar = useServerFn(listarCarrinhosMimo),
    sincronizar = useServerFn(sincronizarCarrinhosMimo);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["mimo-carrinhos", pagina],
    queryFn: () => listar({ data: { pagina } }),
    refetchInterval: 30000,
  });
  const sync = useMutation({
    mutationFn: () => sincronizar(),
    onSuccess: async () => {
      setPagina(0);
      await qc.invalidateQueries({ queryKey: ["mimo-carrinhos"] });
    },
  });
  const shopify = q.data?.plataforma === "shopify";
  const nomeLoja = shopify ? "Shopify" : "Nuvemshop";
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <MimoCabecalho
        faixa="Marketing · Automações"
        titulo="Recuperação de carrinhos"
        icon={ShoppingCart}
        descricao="Acompanhe os carrinhos da loja virtual e as compras identificadas."
      />
      <ol aria-label="Como funciona" className="grid gap-2 sm:grid-cols-3">
        {COMO_FUNCIONA.map((texto, i) => (
          <li
            key={texto}
            className="flex items-center gap-3 rounded-xl bg-secondary/70 px-4 py-3 text-sm"
          >
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-card font-display text-sm"
            >
              {i + 1}
            </span>
            <span className="flex-1">{texto}</span>
            {i < COMO_FUNCIONA.length - 1 && (
              <ArrowRight
                aria-hidden="true"
                className="hidden size-4 text-muted-foreground sm:block"
              />
            )}
          </li>
        ))}
      </ol>
      {resultadoConexao === "sucesso" && (
        <MimoAviso tom="ativo">Loja conectada. Sincronize para atualizar os carrinhos.</MimoAviso>
      )}
      {resultadoConexao === "falha" && (
        <MimoAviso tom="erro" role="alert">
          {(Object.hasOwn(falhasConexao, motivoConexao ?? "")
            ? falhasConexao[motivoConexao!]
            : undefined) ??
            "Não foi possível concluir a autorização. Inicie a conexão novamente nesta tela."}
        </MimoAviso>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <MimoRecuperacaoResumo />
        <MimoEmailResumo checkoutTeste={q.data?.carrinhos.find((c) => c.url)?.id} />
      </div>
      {q.isPending ? (
        <MimoCarregando />
      ) : q.isError ? (
        <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
          <p className="text-destructive">{q.error.message}</p>
          <Button variant="outline" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : (
        <>
          <section className={cn(mimoCartao, "space-y-4 text-sm")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Store aria-hidden="true" className="size-5 text-primary" />
                <h2 className="text-lg">Loja {nomeLoja}</h2>
                <MimoSelo tom={q.data.configurada ? "ativo" : "atencao"}>
                  {q.data.configurada ? "Conectada" : "Não conectada"}
                </MimoSelo>
              </div>
              <div className="flex flex-wrap gap-2">
                {!shopify && (
                  <Button
                    variant="outline"
                    disabled={
                      !q.data.disponivel ||
                      !q.data.podeConectar ||
                      conexao.isPending ||
                      sync.isPending
                    }
                    onClick={() => conexao.mutate()}
                  >
                    {conexao.isPending
                      ? "Abrindo autorização…"
                      : q.data.configurada
                        ? "Reautorizar Nuvemshop"
                        : "Conectar Nuvemshop"}
                  </Button>
                )}
                <Button
                  disabled={
                    !q.data.disponivel || !q.data.configurada || sync.isPending || q.isFetching
                  }
                  onClick={() => sync.mutate()}
                >
                  <RefreshCw className={sync.isPending ? "motion-safe:animate-spin" : ""} />
                  {sync.isPending ? "Sincronizando…" : "Sincronizar loja"}
                </Button>
              </div>
            </div>
            <p className="text-muted-foreground">
              {q.data.sincronizadoEm
                ? "Última sincronização: " + new Date(q.data.sincronizadoEm).toLocaleString("pt-BR")
                : "Nenhuma sincronização concluída."}
            </p>
            {!q.data.disponivel || !q.data.configurada ? (
              <MimoAviso tom="atencao">
                {!q.data.disponivel
                  ? "A recuperação de carrinhos está em preparação."
                  : `A conexão da ${nomeLoja} ainda não foi configurada.`}
              </MimoAviso>
            ) : null}
            {shopify ? (
              <p className="text-muted-foreground">
                A Shopify está conectada pelo app da loja (o mesmo de Vendas por canal). Os
                carrinhos acumulados recebem lembrete um a um, pelo botão de cada carrinho.
              </p>
            ) : (
              <p className="text-muted-foreground">
                Quem administra a loja na Nuvemshop precisa autorizar a conexão no mesmo navegador.
                Use a conta do marketing nessa etapa.
              </p>
            )}
            {!shopify && !q.data.podeConectar && (
              <p className="text-muted-foreground">
                O aplicativo da integração ainda precisa ser cadastrado e configurado.
              </p>
            )}
            {conexao.isError && (
              <MimoAviso tom="erro" role="alert">
                {conexao.error.message}
              </MimoAviso>
            )}
            {sync.isError && (
              <MimoAviso tom="erro" role="alert">
                {sync.error.message}
              </MimoAviso>
            )}
            {sync.isSuccess && (
              <MimoAviso tom="ativo">
                Sincronização concluída. Esta ação não dispara mensagens.
              </MimoAviso>
            )}
          </section>
          <section className="space-y-3">
            <div>
              <h2 className="text-lg">Carrinhos</h2>
              <p className="text-sm text-muted-foreground">
                {q.data.total} carrinhos registrados. A {nomeLoja} pode levar algumas horas para
                disponibilizar um carrinho abandonado.
              </p>
            </div>
            {!q.data.carrinhos.length && (
              <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
                <div className="max-w-md">
                  <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                    <ShoppingCart aria-hidden="true" className="size-6" />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Nenhum carrinho nesta página. Após conectar e sincronizar a loja, os dados
                    disponíveis aparecerão aqui.
                  </p>
                </div>
              </div>
            )}
            {q.data.carrinhos.map((c) => {
              const previa = preverLembreteMimo({
                atualizadoEm: c.atualizadoEm,
                temContato: !!(c.email || c.telefone),
                temLink: !!c.url,
                temPedido: !!c.pedido,
              });
              return (
                <article key={c.id} className={cn(mimoCartao, "space-y-3")}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base">{c.nome || "Cliente sem nome"}</h3>
                      <p className="text-xs text-muted-foreground">
                        Carrinho #{c.id} · Contato disponível: {c.canais}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <MimoSelo tom={c.pedido ? "ativo" : "neutro"}>{c.situacao}</MimoSelo>
                      <p className="font-display text-xl tabular-nums">{moeda(c.total, c.moeda)}</p>
                    </div>
                  </div>
                  {c.pedido && (
                    <p className="rounded-xl bg-success/10 px-4 py-3 text-sm">
                      Pedido #{c.pedido.numero} · {moeda(c.pedido.total, c.pedido.moeda)}. Lembretes
                      de carrinho bloqueados.
                    </p>
                  )}
                  <details className="text-sm">
                    <summary className="cursor-pointer text-primary underline-offset-4 hover:underline">
                      Ver detalhes
                    </summary>
                    <div className="mt-2 space-y-1 rounded-xl bg-muted/60 p-4">
                      <p className="font-medium">
                        Estimativa de horário · Não confirma agendamento
                      </p>
                      {previa.previstoPara && (
                        <p>
                          Horário possível:{" "}
                          {new Date(previa.previstoPara).toLocaleString("pt-BR", {
                            timeZone: "America/Sao_Paulo",
                          })}{" "}
                          (Brasília)
                        </p>
                      )}
                      <p>{previa.motivo}</p>
                      <p>E-mail: {c.email || "Não informado"}</p>
                      <p>Telefone: {c.telefone || "Não informado"}</p>
                      {c.itens.map((item, i) => (
                        <p key={i}>
                          {item.quantidade} × {item.nome}
                        </p>
                      ))}
                      <p className="text-xs text-muted-foreground">
                        Atualizado na loja: {new Date(c.atualizadoEm).toLocaleString("pt-BR")}
                      </p>
                    </div>
                  </details>
                  {c.url && (
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                      >
                        Abrir carrinho na loja
                      </a>
                    </Button>
                  )}
                  <div className="grid gap-x-6 md:grid-cols-2">
                    <MimoCarrinhoEnvioManual
                      key={c.id}
                      id={c.id}
                      nome={c.nome}
                      telefone={c.telefone}
                      url={c.url}
                      diagnostico={c.recuperacao}
                    />
                    <MimoEmailEnvioManual
                      id={c.id}
                      nome={c.nome}
                      email={c.email}
                      url={c.url}
                      diagnostico={c.emailRecuperacao}
                    />
                  </div>
                </article>
              );
            })}
            {q.data.total > POR_PAGINA && (
              <nav
                aria-label="Páginas de carrinhos"
                className="flex items-center justify-end gap-3"
              >
                <Button
                  variant="outline"
                  disabled={!pagina || q.isFetching || sync.isPending}
                  onClick={() => setPagina((p) => p - 1)}
                >
                  Anterior
                </Button>
                <span className="text-sm tabular-nums">
                  {pagina + 1}/{Math.ceil(q.data.total / POR_PAGINA)}
                </span>
                <Button
                  variant="outline"
                  disabled={
                    (pagina + 1) * POR_PAGINA >= q.data.total || q.isFetching || sync.isPending
                  }
                  onClick={() => setPagina((p) => p + 1)}
                >
                  Próxima
                </Button>
              </nav>
            )}
          </section>
          <p className="text-xs text-muted-foreground">
            Uma compra identificada não comprova recuperação pela automação. Não há receita
            atribuída nesta etapa.
          </p>
        </>
      )}
      <MimoRecolhivel titulo="Regras do primeiro lembrete">
        <div className="space-y-2 text-muted-foreground">
          <p>
            Envios permitidos 24 horas por dia. Um único lembrete por WhatsApp, com 10% de desconto
            pelo cupom MIMOCONSULTOR.
          </p>
          <p>
            A prévia conta duas horas da última atualização conhecida do carrinho. A loja pode
            disponibilizar o abandono com algumas horas de atraso.
          </p>
          <p>
            Somente carrinhos criados após a ativação entram na fila. O histórico anterior fica fora
            da automação e pode receber um lembrete manual pela equipe, quando elegível.
          </p>
          <p>
            Antes de cada envio, a automação consulta novamente os pedidos da loja. Uma resposta do
            cliente interrompe os lembretes e deixa o atendimento com a equipe.
          </p>
        </div>
      </MimoRecolhivel>
      <MimoCarrinhosMensagens />
    </div>
  );
}
