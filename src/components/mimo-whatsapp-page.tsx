import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Check, MessageCircle, QrCode, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { MimoCarregando } from "./mimo-carregando";
import { MimoComercialNumeros } from "./mimo-comercial-numeros";
import {
  MimoAviso,
  MimoCabecalho,
  MimoRecolhivel,
  MimoSelo,
  mimoCartao,
  type MimoTom,
} from "./mimo-ui";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import {
  estadoWhatsAppMimo,
  conectarWhatsAppMimo,
  ativarWhatsAppMimo,
  pausarWhatsAppMimo,
  trocarWhatsAppMimo,
  ativarWhatsAppSecundarioMimo,
  criarWhatsAppSecundarioMimo,
  statusWhatsAppSecundarioMimo,
} from "@/lib/mimo-whatsapp.functions";

const PASSOS = ["Ler o QR Code", "Confirmar o número", "Pronto para usar"];

export function MimoWhatsAppPage() {
  const { user } = useAuth();
  const estado = useServerFn(estadoWhatsAppMimo),
    conectar = useServerFn(conectarWhatsAppMimo),
    ativar = useServerFn(ativarWhatsAppMimo),
    pausar = useServerFn(pausarWhatsAppMimo),
    trocar = useServerFn(trocarWhatsAppMimo);
  const criarSecundaria = useServerFn(criarWhatsAppSecundarioMimo), statusSecundaria = useServerFn(statusWhatsAppSecundarioMimo), ativarSecundaria = useServerFn(ativarWhatsAppSecundarioMimo);
  const [secundaria, setSecundaria] = useState<{status:string; qrcode:string|null; numero:string|null}>({status:"desconectado",qrcode:null,numero:null});
  const [erroSecundaria, setErroSecundaria] = useState("");
  const [qr, setQr] = useState<string | null>(null),
    [confirmado, setConfirmado] = useState(false),
    [ocupado, setOcupado] = useState(false),
    [erro, setErro] = useState(""),
    [aviso, setAviso] = useState(""),
    [confirmarTroca, setConfirmarTroca] = useState(false);
  const q = useQuery({
    queryKey: ["mimo-whatsapp-conexao", user?.id],
    enabled: !!user,
    queryFn: () => estado(),
    staleTime: 10_000,
    refetchOnMount: "always",
    refetchInterval: (query) => {
      const estado = query.state.data;
      return qr ||
        estado?.status === "connecting" ||
        (estado?.status === "connected" && !estado.numero)
        ? 12000
        : false;
    },
    retry: false,
  });
  useEffect(() => {
    setConfirmado(false);
    if (q.data?.status === "connected") {
      setQr(null);
      setAviso("");
    } else if (q.data?.qrcode) setQr(q.data.qrcode);
  }, [q.data?.numero, q.data?.status, q.data?.qrcode]);
  const gestaoSecundaria = q.data?.papel === "administrador" || q.data?.papel === "gestor";
  const consultandoSecundaria = useRef(false);
  async function atualizarSecundaria() {
    // A slow answer must not stack another request from the 12 s timer.
    if (consultandoSecundaria.current) return;
    consultandoSecundaria.current = true;
    try {
      setSecundaria(await statusSecundaria());
      setErroSecundaria("");
    } catch {
      setErroSecundaria("Não foi possível consultar a linha própria. Tente atualizar de novo.");
    } finally {
      consultandoSecundaria.current = false;
    }
  }
  useEffect(() => { if (gestaoSecundaria) void atualizarSecundaria(); }, [gestaoSecundaria]);
  // While the QR is on screen, check every 12 s whether it was scanned (one request at a time, never a burst).
  const aguardandoLeitura = !!secundaria.qrcode && secundaria.status !== "connected";
  useEffect(() => {
    if (!aguardandoLeitura) return;
    const t = setInterval(() => void atualizarSecundaria(), 12000);
    return () => clearInterval(t);
  }, [aguardandoLeitura]);
  async function executarSecundaria(fn: () => Promise<void>) {
    setErroSecundaria("");
    setAviso("");
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      setErroSecundaria(e instanceof Error ? e.message : "Não foi possível concluir a conexão do seu WhatsApp.");
    } finally {
      setOcupado(false);
    }
  }
  async function executar(fn: () => Promise<void>) {
    setErro("");
    setAviso("");
    setOcupado(true);
    try {
      await fn();
      await q.refetch();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir.");
    } finally {
      setOcupado(false);
    }
  }
  if (!user || q.isPending) return <MimoCarregando />;
  if (q.isError || !q.data)
    return (
      <section className="mx-auto max-w-4xl space-y-3 px-4 py-6 md:px-8 md:py-8">
        <MimoAviso tom="erro" role="alert">
          Não foi possível carregar a conexão da MiMo.
        </MimoAviso>
        <Button onClick={() => void q.refetch()}>Tentar novamente</Button>
      </section>
    );
  const d = q.data;
  const atual = d.vinculos.find((v) => v.minhaConexao && v.numero === d.numero && v.ativo);
  const conectado = d.status === "connected";
  const passo = !conectado ? 0 : atual ? 2 : 1;
  const tomStatus: MimoTom = conectado ? "ativo" : d.status === "connecting" ? "atencao" : "neutro";
  return (
    <section className="mx-auto max-w-4xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa={d.gestao ? "Atendimento · Entrada de contatos" : "Atendimento · Conexão pessoal"}
        titulo="WhatsApp MiMo"
        icon={MessageCircle}
        descricao={
          d.gestao
            ? "Conecte o número comercial e confirme a entrada automática de novos contatos no menu Leads."
            : "Use seu WhatsApp pessoal para enviar e receber mensagens no chat de leads já cadastrados na MiMo. Seu número não cadastra novos leads automaticamente."
        }
      />
      {(d.papel === "administrador" || d.papel === "gestor") && (
        <div className={cn(mimoCartao, "space-y-3")}>
          <div><h2 className="text-lg">Seu WhatsApp para responder leads</h2><p className="text-sm text-muted-foreground">Conecte um número diferente da entrada da IA. As respostas humanas ficam bloqueadas até esta linha estar ativa.</p></div>
          {secundaria.status === "connected" && secundaria.numero ? <p className="text-sm">Número próprio conectado: <strong>+{secundaria.numero}</strong></p> : <Button disabled={ocupado} onClick={() => void executarSecundaria(async () => { const r = await criarSecundaria(); setSecundaria({ status: r.status, qrcode: r.qrcode, numero: null }); })}>Conectar WhatsApp próprio</Button>}
          {erroSecundaria && <MimoAviso tom="erro" role="alert">{erroSecundaria}</MimoAviso>}
          {aguardandoLeitura && <img src={secundaria.qrcode!} alt="QR Code do WhatsApp próprio" className="size-56 rounded-lg border object-contain" />}
          {aguardandoLeitura && <Button variant="outline" disabled={ocupado} onClick={() => void executarSecundaria(atualizarSecundaria)}>Já li o QR Code, atualizar</Button>}
          {secundaria.status === "connected" && secundaria.numero && <Button variant="outline" disabled={ocupado} onClick={() => void executarSecundaria(async () => { await ativarSecundaria({ data: { numero: secundaria.numero! } }); await q.refetch(); setAviso("Número próprio confirmado para respostas humanas."); })}>Confirmar número para responder</Button>}
        </div>
      )}
      <ol aria-label="Etapas da conexão" className="grid gap-2 sm:grid-cols-3">
        {PASSOS.map((nome, i) => (
          <li
            key={nome}
            aria-current={i === passo ? "step" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-colors",
              i === passo
                ? "border-primary bg-card font-medium"
                : i < passo
                  ? "border-success/30 bg-success/10"
                  : "border-border text-muted-foreground",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full font-display text-sm",
                i < passo
                  ? "bg-success text-white"
                  : i === passo
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted",
              )}
            >
              {i < passo ? <Check className="size-4" /> : i + 1}
            </span>
            {nome}
          </li>
        ))}
      </ol>
      <div className={cn(mimoCartao, "space-y-5")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg">Sua conexão</h2>
              <MimoSelo tom={tomStatus}>
                {conectado
                  ? "Conectado"
                  : d.status === "connecting"
                    ? "Aguardando"
                    : "Desconectado"}
              </MimoSelo>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {conectado
                ? d.numero
                  ? `Número conectado: +${d.numero}`
                  : "Conectado. Aguardando identificação do número."
                : d.status === "connecting"
                  ? "Aguardando leitura do QR Code"
                  : d.status === "unknown"
                    ? "Status não confirmado"
                    : "WhatsApp desconectado"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={ocupado || q.isFetching}
              onClick={() => void q.refetch()}
            >
              <RefreshCw className={q.isFetching ? "motion-safe:animate-spin" : ""} />
              Atualizar status
            </Button>
            {d.gestao && conectado && (
              <Button
                variant="outline"
                disabled={ocupado || q.isFetching || !d.numero || !d.desafio}
                onClick={() => setConfirmarTroca(true)}
              >
                Trocar número
              </Button>
            )}
          </div>
        </div>
        {d.gestao && (
          <AlertDialog open={confirmarTroca} onOpenChange={setConfirmarTroca}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Trocar o WhatsApp conectado?</AlertDialogTitle>
                <AlertDialogDescription>
                  O número atual será desconectado desta conta. A captura de leads, o agente e a
                  recuperação por WhatsApp ficarão pausados. Depois, leia o QR Code com o celular do
                  novo número, confirme o número comercial e reative os serviços que deseja usar.
                  Seus leads e históricos serão preservados.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    const { numero, desafio } = d;
                    if (!numero || !desafio) return;
                    void executar(async () => {
                      setQr(null);
                      setConfirmado(false);
                      const r = await trocar({ data: { numero, desafio, confirmado: true } });
                      if (r.qrcode) setQr(r.qrcode);
                      setAviso(
                        "Troca iniciada. Conecte o novo número pelo QR Code e confirme-o abaixo. O agente e a recuperação por WhatsApp continuam pausados até a reativação.",
                      );
                    });
                  }}
                >
                  Desconectar e gerar QR Code
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        {!d.disponivel && (
          <MimoAviso tom="atencao">
            O serviço de conexão precisa ser configurado pela administração do sistema.
          </MimoAviso>
        )}
        {!d.gestao && !d.conversaPessoalDisponivel && (
          <MimoAviso tom="atencao">
            Atendimento pessoal indisponível: o pareamento pode ser feito, mas o envio de mensagens
            pelo seu número está desativado e nada sai pelo número compartilhado.
          </MimoAviso>
        )}
        {!d.compativel && (
          <MimoAviso tom="atencao">
            Sua conta usa outro provedor. O pareamento da MiMo nesta tela usa a conexão própria por
            QR Code.
          </MimoAviso>
        )}
        {d.erro && (
          <MimoAviso tom="erro" role="alert">
            {d.erro}
          </MimoAviso>
        )}
        {!conectado && (
          <Button
            size="lg"
            disabled={ocupado || !d.disponivel || !d.compativel}
            onClick={() =>
              void executar(async () => {
                const r = await conectar();
                setQr(r.qrcode);
                setAviso(
                  r.qrcode
                    ? "No celular, abra WhatsApp → Aparelhos conectados → Conectar um aparelho."
                    : "Atualize o status para conferir a conexão.",
                );
              })
            }
          >
            <QrCode />
            {ocupado ? "Preparando conexão…" : qr ? "Atualizar QR Code" : "Conectar WhatsApp"}
          </Button>
        )}
        {qr && (
          <div className="flex flex-wrap items-center gap-5 rounded-xl bg-muted/60 p-4">
            <img
              className="size-64 max-w-full rounded-xl bg-white p-3"
              src={qr}
              alt="QR Code para conectar o WhatsApp da sua conta"
            />
            <p className="max-w-xs text-sm text-muted-foreground">
              {d.gestao
                ? "Leia com o WhatsApp comercial. A captura só será ativada após confirmar o número abaixo."
                : "Leia com o WhatsApp da sua conta. O atendimento só será ativado após você confirmar o número."}
            </p>
          </div>
        )}
        {conectado && d.numero && !atual && d.conversaPessoalDisponivel && (
          <div className="space-y-4 rounded-xl border border-primary/40 bg-accent/40 p-4">
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={confirmado}
                disabled={ocupado}
                onChange={(e) => setConfirmado(e.target.checked)}
              />
              <span>
                Confirmo que <strong>+{d.numero}</strong>{" "}
                {d.gestao
                  ? "é o número comercial da MiMo e autorizo cadastrar os novos contatos recebidos como leads da empresa."
                  : "é meu WhatsApp e autorizo seu uso no chat de leads já cadastrados. Isso não ativa o cadastro automático de leads."}
              </span>
            </label>
            <Button
              disabled={ocupado || !confirmado || !d.desafio || !d.disponivel || !d.compativel}
              onClick={() => {
                const { numero, desafio } = d;
                if (!numero || !desafio || !confirmado) return;
                void executar(async () => {
                  await ativar({ data: { numero, desafio, confirmado: true } });
                  setAviso(
                    d.gestao
                      ? "Captura ativada. Envie uma nova mensagem de teste de outro número e confira o menu Leads."
                      : "Atendimento pessoal ativo para leads já cadastrados na MiMo.",
                  );
                });
              }}
            >
              {ocupado
                ? "Ativando…"
                : d.gestao
                  ? "Ativar leads automáticos"
                  : "Ativar atendimento pessoal"}
            </Button>
          </div>
        )}
        {atual && d.conversaPessoalDisponivel && (
          <MimoAviso tom="ativo">
            {d.gestao
              ? `Leads automáticos ativos para +${d.numero}. Novas mensagens recebidas podem cadastrar o contato sem duplicar telefones.`
              : `Atendimento pessoal ativo em +${d.numero}, somente para leads já cadastrados.`}
          </MimoAviso>
        )}
        {aviso && <MimoAviso>{aviso}</MimoAviso>}
        {erro && (
          <MimoAviso tom="erro" role="alert">
            {erro}
          </MimoAviso>
        )}
        <p className="text-xs text-muted-foreground">
          Esta conexão é a mesma usada no restante da sua conta.
          {d.gestao &&
            " A ativação começa com novas mensagens; os cadastros e configurações de IA já existentes permanecem como estão."}
          {d.servidor && (
            <span className="block break-all">Servidor configurado: {d.servidor}</span>
          )}
        </p>
      </div>
      <section className="space-y-3">
        <h2 className="text-lg">
          {d.gestao ? "Números vinculados à MiMo" : "Meu vínculo com a MiMo"}
        </h2>
        {!d.vinculos.length ? (
          <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            Nenhum número confirmado ainda.
          </p>
        ) : (
          d.vinculos.map((v) => {
            const ligado = d.gestao ? v.ativo : v.ativo && d.conversaPessoalDisponivel;
            return (
              <div
                className={cn(mimoCartao, "flex flex-wrap items-center justify-between gap-3 py-4")}
                key={v.id}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium tabular-nums">+{v.numero}</p>
                    <MimoSelo tom={ligado ? "ativo" : "neutro"}>
                      {d.gestao
                        ? v.ativo
                          ? "Vínculo ativo"
                          : "Vínculo pausado"
                        : ligado
                          ? "Atendimento ativo"
                          : "Atendimento desativado"}
                    </MimoSelo>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Confirmado em {new Date(v.confirmadoEm).toLocaleString("pt-BR")}
                  </p>
                </div>
                {v.ativo && (
                  <Button
                    variant="outline"
                    disabled={ocupado}
                    onClick={() =>
                      void executar(async () => {
                        await pausar({ data: { id: v.id } });
                        setAviso(
                          d.gestao
                            ? "Captura pausada. O WhatsApp continua conectado à sua conta."
                            : "Atendimento pessoal pausado. O WhatsApp continua conectado à sua conta.",
                        );
                      })
                    }
                  >
                    {d.gestao ? "Pausar captura" : "Pausar atendimento"}
                  </Button>
                )}
              </div>
            );
          })
        )}
      </section>
      {d.gestao && (
        <MimoRecolhivel titulo="Configurações avançadas: números adicionais e avisos internos">
          <MimoComercialNumeros />
        </MimoRecolhivel>
      )}
    </section>
  );
}
