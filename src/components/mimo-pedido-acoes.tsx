import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, X, FileDown, Eye, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Escolha } from '@/components/mimo-lead-editor';
import { alterarStatusPedidoMimo, historicoPedidoMimo, restaurarVersaoMimo, emitirPropostaMimo, listarPropostasMimo, arquivoPropostaMimo } from '@/lib/mimo-pedido.functions';
import { compararVersoes, erroTransicao, motivoCancelamentoSchema, podeEditarPedido, bloqueioAcao, opcoesStatus, TRANSICOES } from '@/lib/mimo-tira-regras';
import { usePedidosNoOmie } from '@/components/mimo-enviar-omie';
import { dinheiro, calcularPedido, STATUS, type Pedido, type PedidoSalvo, type StatusPedido } from '@/lib/mimo-pedido';
import { gerarPdfProposta, mensagemWhatsApp } from '@/lib/mimo-proposta';
import type { ContextoTira } from '@/components/mimo-pedido-editor';
import { avisoPoliticaCredito, type ContextoCredito } from '@/lib/mimo-politica-credito';

export async function baixarProposta(d: Parameters<typeof gerarPdfProposta>[0], visualizar=false) {
  const blob=await gerarPdfProposta(d);const url=URL.createObjectURL(blob);
  if(visualizar)window.open(url,'_blank','noopener,noreferrer');else {const a=document.createElement('a');a.href=url;a.download=`${d.numero}-v${d.versao}.pdf`;a.click();}
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
const ETAPAS: readonly StatusPedido[] = ['rascunho', 'aguardando_pagamento', 'confirmado', 'faturado', 'enviado', 'entregue'];
const ACAO: Record<StatusPedido, { rotulo: string; voltar?: string; titulo: string; efeito: string }> = {
  rascunho: { rotulo: 'Voltar a rascunho', titulo: 'Voltar o pedido a rascunho?', efeito: 'O pedido volta a ser um rascunho.' },
  aguardando_pagamento: { rotulo: 'Aguardar pagamento', voltar: 'Voltar a aguardar pagamento', titulo: 'Aguardar o pagamento?', efeito: 'O pedido fica aguardando o pagamento do cliente.' },
  confirmado: { rotulo: 'Confirmar', titulo: 'Confirmar o pedido?', efeito: 'O pedido passa a valer e segue para o faturamento.' },
  faturado: { rotulo: 'Faturar', titulo: 'Faturar o pedido?', efeito: 'Depois de faturado, os valores do pedido não podem mais ser alterados.' },
  enviado: { rotulo: 'Enviar', titulo: 'Marcar o pedido como enviado?', efeito: 'Registra que o pedido saiu para entrega.' },
  entregue: { rotulo: 'Entregar', titulo: 'Marcar o pedido como entregue?', efeito: 'Registra que o cliente recebeu o pedido. É a última etapa.' },
  cancelado: { rotulo: 'Cancelar pedido', titulo: 'Cancelar o pedido?', efeito: 'O pedido é encerrado e não pode ser reaberto.' },
};
// Etapa só de exibição (pedido do usuário, 15/12/2026): o pedido confirmado que já foi criado no Omie.
// Não é um status do pedido; vem da leitura dos pedidos do painel no Omie (código MIMO-<número>).
type EtapaVisivel = StatusPedido | 'omie';
const ETAPAS_VISIVEIS: readonly EtapaVisivel[] = ['rascunho', 'aguardando_pagamento', 'confirmado', 'omie', 'faturado', 'enviado', 'entregue'];
function rotuloAcao(s: StatusPedido, posicao: number) {
  const a = ACAO[s];
  return a.voltar && ETAPAS.indexOf(s) < posicao ? a.voltar : a.rotulo;
}

export function AcoesPedido({atual,pedido,contexto,igual,ocupado,executar,onSaved,credito}:{atual:PedidoSalvo|null;pedido:Pedido;contexto:ContextoTira;igual:boolean;ocupado:boolean;executar:(fn:()=>Promise<void>)=>Promise<void>;onSaved:()=>void;credito?:ContextoCredito|null}) {
  const alterar = useServerFn(alterarStatusPedidoMimo);
  const [destino, setDestino] = useState<StatusPedido | null>(null);
  const [motivo, setMotivo] = useState('');
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const [erro, setErro] = useState('');
  const estado: StatusPedido = atual?.status ?? 'rascunho';
  const posicao = ETAPAS.indexOf(estado);
  const veOmie = contexto.disponivel && opcoesStatus(contexto.papel, 'confirmado').includes('faturado');
  const noOmie = usePedidosNoOmie(veOmie && estado === 'confirmado');
  const pedidoNoOmie = atual && noOmie?.[atual.numero] && !noOmie[atual.numero]!.cancelado ? noOmie[atual.numero]! : null;
  const etapaVisivel: EtapaVisivel = estado === 'confirmado' && pedidoNoOmie ? 'omie' : estado;
  const posicaoVisivel = ETAPAS_VISIVEIS.indexOf(etapaVisivel);
  const rotuloEtapa = (s: EtapaVisivel) => s === 'omie' ? (pedidoNoOmie ? `No Omie · nº ${pedidoNoOmie.numeroOmie}` : 'No Omie') : STATUS[s];
  const doc = { ...pedido, pagamento: { ...pedido.pagamento, faturadoEm: destino === 'faturado' ? data : pedido.pagamento.faturadoEm } };
  const validacao = destino ? erroTransicao(contexto.papel, estado, destino, doc, atual?.pix ?? null) : null;
  const avisoCredito = destino && credito ? avisoPoliticaCredito(destino, doc, credito) : null;

  // Só as ações possíveis na etapa atual; a que mais avança o pedido é a principal.
  const acoes = TRANSICOES[estado].map(s => ({ s, bloqueio: bloqueioAcao(contexto.papel, estado, s, contexto.disponivel, !!atual, igual) }));
  const principal = acoes.filter(a => ETAPAS.indexOf(a.s) > posicao).at(-1)?.s;
  const aviso = !contexto.disponivel ? 'Ações indisponíveis até a ativação autorizada.'
    : !atual ? 'Salve o pedido para liberar as ações.'
    : !igual ? 'Salve ou descarte as alterações para liberar as ações.'
    : !acoes.length ? 'Não há mais ações para este pedido.'
    : [...new Set(acoes.map(a => a.bloqueio).filter(Boolean))].join(' ');

  const confirmar = () => void executar(async () => {
    if (!atual || !destino) return;
    if (destino === 'cancelado') {
      const v = motivoCancelamentoSchema.safeParse(motivo);
      if (!v.success) { setErro(v.error.issues[0]?.message ?? 'Informe o motivo.'); return; }
    }
    await alterar({ data: { id: atual.id, versao: atual.versao, status: destino, motivo: destino === 'cancelado' ? motivo : null, faturadoEm: destino === 'faturado' ? data : null } });
    setDestino(null); onSaved();
  });

  return <section aria-label="Andamento do pedido" className="space-y-3 border-y border-border py-4">
    {estado === 'cancelado'
      ? <p className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-sm font-medium text-destructive"><X aria-hidden="true" className="size-4" />Pedido cancelado</p>
      : <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-xs">{ETAPAS_VISIVEIS.map((s, i) => <li key={s} className="flex items-center gap-1.5" aria-current={i === posicaoVisivel ? 'step' : undefined}>
          {i > 0 && <span aria-hidden="true" className={`h-px w-3 sm:w-5 ${i <= posicaoVisivel ? 'bg-primary' : 'bg-border'}`} />}
          <span className={i === posicaoVisivel ? 'rounded-full bg-primary px-2.5 py-1 font-medium text-primary-foreground' : i < posicaoVisivel ? 'inline-flex items-center gap-1 text-foreground' : 'text-muted-foreground'}>
            {i < posicaoVisivel && <Check aria-hidden="true" className="size-3 text-primary" />}{rotuloEtapa(s)}
          </span>
        </li>)}</ol>}
    {acoes.length > 0 && <div className="flex flex-wrap items-center gap-2">{acoes.map(({ s, bloqueio }) =>
      <Button key={s} variant={s === principal ? 'default' : s === 'cancelado' ? 'ghost' : 'outline'} className={s === 'cancelado' ? 'text-destructive hover:bg-destructive/10 hover:text-destructive sm:ml-auto' : undefined} disabled={!!bloqueio || ocupado} onClick={() => { setDestino(s); setErro(''); }}>
        {s === 'cancelado' ? <X /> : s === principal ? <ArrowRight /> : null}{rotuloAcao(s, posicao)}
      </Button>)}</div>}
    {aviso && <p role="status" className="text-xs text-muted-foreground">{aviso}</p>}
    <Dialog open={destino !== null} onOpenChange={v => { if (!v && !ocupado) setDestino(null); }}>
      <DialogContent className="mimo-tira max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader><DialogTitle>{destino ? ACAO[destino].titulo : 'Ação do pedido'}</DialogTitle><DialogDescription>{destino && ACAO[destino].efeito} O histórico do pedido é preservado.</DialogDescription></DialogHeader>
        {destino === 'cancelado' && <label className="grid gap-2 text-sm">Motivo do cancelamento (obrigatório)<Textarea aria-label="Motivo do cancelamento" value={motivo} maxLength={1000} onChange={e => setMotivo(e.target.value)} /></label>}
        {destino === 'faturado' && <label className="grid gap-2 text-sm">Data de faturamento<Input aria-label="Faturar em" type="date" value={data} onChange={e => setData(e.target.value)} /></label>}
        {avisoCredito && !erro && !validacao && <p className="text-sm text-amber-800 dark:text-amber-200">{avisoCredito}</p>}
        {(erro || validacao) && <p role="alert" className="text-sm text-destructive">{erro || validacao}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={ocupado} onClick={() => setDestino(null)}>Voltar</Button>
          <Button variant={destino === 'cancelado' ? 'destructive' : 'default'} disabled={!contexto.disponivel || !atual || ocupado || !!validacao} onClick={confirmar}>{destino === 'cancelado' ? <X /> : <Check />}{destino ? rotuloAcao(destino, posicao) : 'Confirmar'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </section>;
}
export function HistoricoPedido({atual,contexto,executar,onSaved}:{atual:PedidoSalvo|null;contexto:ContextoTira;executar:(fn:()=>Promise<void>)=>Promise<void>;onSaved:()=>void}) {
  const buscar=useServerFn(historicoPedidoMimo),restaurar=useServerFn(restaurarVersaoMimo);const [a,setA]=useState('');const [b,setB]=useState('');const [origem,setOrigem]=useState<number|null>(null);const [busy,setBusy]=useState(false);
  const q=useQuery({queryKey:['mimo-pedido-historico',atual?.id,atual?.versao],queryFn:()=>buscar({data:{id:atual?.id??''}}),enabled:contexto.disponivel&&!!atual});
  const lista=q.data??[];const va=lista.find(v=>String(v.versao)===a),vb=lista.find(v=>String(v.versao)===b);const opcoes={'':'Selecionar versão',...Object.fromEntries(lista.map(v=>[v.versao,`Versão ${v.versao}`]))};
  return <section className="space-y-5">{!contexto.disponivel?<p role="status" className="text-sm text-muted-foreground">Histórico, comparação e restauração disponíveis após ativação e gravação de pedidos.</p>:q.isPending?<p role="status">Carregando histórico…</p>:q.error?<p role="alert">Não foi possível carregar o histórico.</p>:!lista.length?<p>Nenhuma versão disponível.</p>:<><div className="grid gap-3 sm:grid-cols-2"><Escolha label="Comparar versão anterior" value={a} opcoes={opcoes} onChange={setA}/><Escolha label="Com versão posterior" value={b} opcoes={opcoes} onChange={setB}/></div>{va&&vb&&<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Campo</th><th>Versão {a}</th><th>Versão {b}</th></tr></thead><tbody>{compararVersoes(va.documento,vb.documento).map(d=><tr key={d.campo} className="border-t border-border"><td className="py-3 pr-3">{d.campo}</td><td className="pr-3">{d.antes}</td><td>{d.depois}</td></tr>)}</tbody></table>{!compararVersoes(va.documento,vb.documento).length&&<p>Sem diferenças comerciais.</p>}</div>}<ol className="space-y-5">{lista.map(v=><li key={v.id} className="space-y-2 border-l-2 border-primary pl-4"><strong>Versão {v.versao} · {v.acao}</strong><p className="text-xs text-muted-foreground">{new Date(v.created_at).toLocaleString('pt-BR')} · {v.autor_id===contexto.usuarioId?'Você':'Membro autorizado'}</p><p className="text-sm">{STATUS[v.documento.status]} · {dinheiro(calcularPedido(v.documento).total)}</p><details className="text-xs"><summary>Detalhes registrados</summary><pre className="mt-2 whitespace-pre-wrap break-words">{JSON.stringify({estadoFinanceiro:v.snapshot,acao:v.detalhes},null,2)}</pre></details><Button variant="outline" size="sm" disabled={!atual||!podeEditarPedido(contexto.papel,atual.status)||v.versao===atual.versao} onClick={()=>setOrigem(v.versao)}><RotateCcw/>Restaurar como nova versão</Button></li>)}</ol></>}
  <Dialog open={origem!==null} onOpenChange={v=>{if(!v&&!busy)setOrigem(null);}}><DialogContent className="mimo-tira w-[calc(100%-2rem)]"><DialogHeader><DialogTitle>Restaurar versão {origem}</DialogTitle><DialogDescription>A versão original será preservada. O pedido receberá uma nova versão e poderá exigir nova cotação de frete.</DialogDescription></DialogHeader><Button disabled={!contexto.disponivel||busy} onClick={()=>void executar(async()=>{if(!atual||!origem)return;setBusy(true);try{await restaurar({data:{id:atual.id,versaoAtual:atual.versao,versaoOrigem:origem}});setOrigem(null);onSaved();}finally{setBusy(false);}})}><RotateCcw/>Criar nova versão</Button></DialogContent></Dialog></section>;
}
export function PropostasPedido({atual,contexto,igual,executar}:{atual:PedidoSalvo|null;contexto:ContextoTira;igual:boolean;executar:(fn:()=>Promise<void>)=>Promise<void>}) {
  const listar=useServerFn(listarPropostasMimo),emitir=useServerFn(emitirPropostaMimo),arquivo=useServerFn(arquivoPropostaMimo);const [busy,setBusy]=useState(false);const [mensagem,setMensagem]=useState('');
  const q=useQuery({queryKey:['mimo-propostas',atual?.id,atual?.versao],queryFn:()=>listar({data:{id:atual?.id??''}}),enabled:contexto.disponivel&&!!atual});
  return <section className="space-y-4 border-t border-border pt-5"><header className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg">Propostas emitidas</h2><Button disabled={!contexto.disponivel||!atual||!igual||busy} onClick={()=>void executar(async()=>{if(!atual)return;setBusy(true);try{await emitir({data:{id:atual.id,versao:atual.versao}});await q.refetch();}finally{setBusy(false);}})}><Check/>Emitir proposta da versão salva</Button></header>{!contexto.disponivel?<p role="status" className="text-sm text-muted-foreground">Emissão e consulta indisponíveis até a ativação. O PDF acima é somente uma prévia não arquivada.</p>:q.isPending?<p>Carregando propostas…</p>:q.error?<p role="alert">Não foi possível carregar as propostas.</p>:!q.data?.length?<p className="text-sm">Nenhuma proposta emitida.</p>:<ul className="divide-y divide-border">{q.data.map(x=><li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><strong className="text-sm">{x.numero}</strong><p className="text-xs text-muted-foreground">Versão {x.versao} · {new Date(x.created_at).toLocaleString('pt-BR')}</p></div><div className="flex gap-2">{[false,true].map(ver=><Button key={String(ver)} variant="outline" size="icon" aria-label={`${ver?'Visualizar':'Baixar'} ${x.numero}`} onClick={()=>void executar(async()=>{const r=await arquivo({data:{id:x.id}});const blob=new Blob([Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0))],{type:'application/pdf'});const url=URL.createObjectURL(blob);if(ver)window.open(url,'_blank','noopener,noreferrer');else{const a=document.createElement('a');a.href=url;a.download=`${r.numero}.pdf`;a.click();}setTimeout(()=>URL.revokeObjectURL(url),60000);})}>{ver?<Eye/>:<FileDown/>}</Button>)}<Button variant="outline" onClick={()=>setMensagem(mensagemWhatsApp({numero:x.numero,versao:x.versao,cliente:x.documento.cliente,pedido:x.documento}))}>Mensagem</Button></div></li>)}</ul>}{mensagem&&<Textarea aria-label="Mensagem da proposta emitida" readOnly rows={10} value={mensagem}/>}</section>;
}
