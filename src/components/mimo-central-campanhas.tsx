import { Fragment, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { MoreHorizontal, Pause, Play, Plus } from "lucide-react";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { MimoAviso, MimoRecolhivel, MimoSelo, mimoCampo } from "./mimo-ui";
import { FormJanela } from "./mimo-central-janela";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import {
  dividirFilaCentralMimo,
  editarCampanhaCentralMimo,
  encerrarCampanhaCentralMimo,
  estadoCampanhaCentralMimo,
  imagemCampanhaMimo,
  moverFilaCentralMimo,
  prepararImagemCampanhaMimo,
  trocarChipCampanhaCentralMimo,
} from "@/lib/mimo-central-disparos.functions";
import {
  BUCKET_IMAGEM_DISPARO,
  descreverJanela,
  IMAGEM_DISPARO_MAX,
  LIMITE,
  partesDivisao,
  problemaMensagem,
  type Janela,
} from "@/lib/mimo-central-disparos";
import type { CampanhaCentral } from "@/lib/mimo-central-disparos.server";
import { campanhaAgendada, mesDaCampanha } from "@/lib/mimo-prospeccao";

type Painel = "editar" | "imagem" | "chip" | "mover" | "dividir" | "encerrar";
type Chip = { id: string; nome: string };
type Acao = (fn: () => Promise<string>) => void;

const ESTADO = {
  ativa: { texto: "Enviando", tom: "ativo" },
  pausada: { texto: "Pausada", tom: "atencao" },
  concluida: { texto: "Concluída", tom: "neutro" },
} as const;

/**
 * Campanhas da Central de disparos, em tabela: iniciar/pausar na linha e, no menu ⋯, editar
 * (nome, texto, limite, janela), trocar chip, mover e dividir a fila, encerrar. Limite, divisão e encerramento pedem
 * confirmação. Toda ação vai para o histórico da central. Gestor só vê.
 */
export function MimoCentralCampanhas({
  campanhas,
  chips,
  nomeChip,
  podeEditar,
  comImagem = false,
  recarregar,
  acoes,
}: {
  campanhas: CampanhaCentral[];
  /** Chips ativos, na ordem da central. */
  chips: Chip[];
  nomeChip: (id: string) => string;
  podeEditar: boolean;
  /** Migração 0100 aplicada: mostra "Imagem da mensagem" no menu. */
  comImagem?: boolean;
  recarregar: () => Promise<void>;
  /** Botões extras no cabeçalho (ex.: Atualizar). */
  acoes?: ReactNode;
}) {
  const [aberto, setAberto] = useState<{ id: string; painel: Painel } | null>(null),
    [ocupado, setOcupado] = useState(false),
    [aviso, setAviso] = useState(""),
    [erro, setErro] = useState(""),
    [encerradas, setEncerradas] = useState(false);
  const trava = useRef(false);

  const executar: Acao = (fn) => {
    if (trava.current) return;
    trava.current = true;
    setOcupado(true);
    setErro("");
    setAviso("");
    void fn()
      .then(async (msg) => {
        setAviso(msg);
        setAberto(null);
        await recarregar();
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : "Não foi possível concluir."))
      .finally(() => {
        trava.current = false;
        setOcupado(false);
      });
  };

  const abertas = campanhas.filter((k) => k.estado !== "concluida");
  const concluidas = campanhas.filter((k) => k.estado === "concluida");
  const lista = encerradas ? campanhas : abertas;

  return (
    <section aria-labelledby="central-campanhas-titulo" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="central-campanhas-titulo" className="text-lg">
          Campanhas ({abertas.length} abertas)
        </h2>
        <div className="flex flex-wrap gap-2">
          {acoes}
          {concluidas.length > 0 && (
            <Button variant="ghost" onClick={() => setEncerradas(!encerradas)}>
              {encerradas ? "Esconder concluídas" : `Mostrar concluídas (${concluidas.length})`}
            </Button>
          )}
          {podeEditar && (
            <Button asChild>
              <Link to="/mimo/carteira">
                <Plus />
                Nova campanha (Carteira)
              </Link>
            </Button>
          )}
        </div>
      </div>

      {aviso && (
        <MimoAviso tom="ativo" role="status">
          {aviso}
        </MimoAviso>
      )}
      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}

      {lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma campanha aberta.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table aria-label="Campanhas" className="w-full min-w-[46rem] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Campanha
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Chip
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Estado
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Na fila
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Enviadas
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  SAIR
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Limite/dia
                </th>
                <th scope="col" className="px-3 py-3">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.map((k) => (
                <LinhaCampanha
                  key={k.id}
                  k={k}
                  chip={nomeChip(k.vinculo_id)}
                  chips={chips}
                  outras={abertas.filter((o) => o.id !== k.id)}
                  nomeChip={nomeChip}
                  podeEditar={podeEditar && k.estado !== "concluida"}
                  comImagem={comImagem}
                  ocupado={ocupado}
                  painel={aberto?.id === k.id ? aberto.painel : null}
                  abrir={(p) => {
                    setErro("");
                    setAberto(p ? { id: k.id, painel: p } : null);
                  }}
                  executar={executar}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const MENU: [Painel, string][] = [
  ["editar", "Editar nome, texto, limite e janela"],
  ["imagem", "Imagem da mensagem"],
  ["chip", "Trocar chip"],
  ["mover", "Mover fila"],
  ["dividir", "Dividir fila"],
];

function LinhaCampanha({
  k,
  chip,
  chips,
  outras,
  nomeChip,
  podeEditar,
  comImagem,
  ocupado,
  painel,
  abrir,
  executar,
}: {
  k: CampanhaCentral;
  chip: string;
  chips: Chip[];
  outras: CampanhaCentral[];
  nomeChip: (id: string) => string;
  podeEditar: boolean;
  comImagem: boolean;
  ocupado: boolean;
  painel: Painel | null;
  abrir: (p: Painel | null) => void;
  executar: Acao;
}) {
  const estado = useServerFn(estadoCampanhaCentralMimo);
  const celula = "border-t border-border px-3 py-3 align-middle";
  return (
    <Fragment>
      <tr aria-label={k.nome}>
        <th scope="row" className={cn(celula, "px-4 text-left font-medium")}>
          {k.nome}
          <span className="block text-xs font-normal text-muted-foreground">
            {k.inicio &&
              `Campanha de ${mesDaCampanha(k.inicio)}, começa em ${k.inicio.split("-").reverse().join("/")} · `}
            {descreverJanela(k.janela)}
            {k.inicio ? " · arte de Marketing › Campanhas" : k.imagem_path && " · com imagem"}
            {k.falhas + k.puladas > 0 && ` · ${k.falhas} recusa(s), ${k.puladas} pulada(s)`}
          </span>
          {k.aviso && (
            <span className="block text-xs font-normal text-[var(--warning)]">{k.aviso}</span>
          )}
        </th>
        <td className={celula}>{chip}</td>
        <td className={celula}>
          <MimoSelo tom={ESTADO[k.estado].tom}>
            {campanhaAgendada(k) ? "Agendada" : ESTADO[k.estado].texto}
          </MimoSelo>
        </td>
        <td className={cn(celula, "text-right tabular-nums")}>{k.fila}</td>
        <td className={cn(celula, "text-right tabular-nums")}>{k.enviadas}</td>
        <td className={cn(celula, "text-right tabular-nums")}>{k.sair}</td>
        <td className={cn(celula, "text-right tabular-nums")}>{k.limite_diario}</td>
        <td className={cn(celula, "whitespace-nowrap text-right")}>
          {podeEditar && (
            <div className="flex items-center justify-end gap-1">
              <Button
                size="sm"
                variant={k.estado === "ativa" ? "outline" : "default"}
                disabled={ocupado}
                onClick={() =>
                  executar(async () => {
                    const novo = k.estado === "ativa" ? "pausada" : "ativa";
                    await estado({ data: { campanhaId: k.id, estado: novo } });
                    return novo === "ativa"
                      ? `"${k.nome}": envio iniciado.`
                      : `"${k.nome}": pausada.`;
                  })
                }
              >
                {k.estado === "ativa" ? <Pause /> : <Play />}
                {k.estado === "ativa" ? "Pausar" : "Iniciar envio"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={ocupado}
                    aria-label={`Mais ações de ${k.nome}`}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {MENU.filter(([p]) => p !== "imagem" || (comImagem && !k.inicio)).map(
                    ([p, rotulo]) => (
                      <DropdownMenuItem key={p} onSelect={() => abrir(p)}>
                        {rotulo}
                      </DropdownMenuItem>
                    ),
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => abrir("encerrar")}
                  >
                    Encerrar campanha
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </td>
      </tr>
      {painel && (
        <tr>
          <td colSpan={8} className="border-t border-border bg-muted/30 px-4 py-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-medium">{k.nome}</span>
              <Button size="sm" variant="ghost" onClick={() => abrir(null)}>
                Fechar
              </Button>
            </div>
            {painel === "editar" && <FormEditar k={k} ocupado={ocupado} executar={executar} />}
            {painel === "imagem" && <FormImagem k={k} ocupado={ocupado} executar={executar} />}
            {painel === "chip" && (
              <FormTrocarChip k={k} chips={chips} ocupado={ocupado} executar={executar} />
            )}
            {painel === "mover" && (
              <FormMover
                k={k}
                outras={outras}
                nomeChip={nomeChip}
                ocupado={ocupado}
                executar={executar}
              />
            )}
            {painel === "dividir" && (
              <FormDividir k={k} chips={chips} ocupado={ocupado} executar={executar} />
            )}
            {painel === "encerrar" && <FormEncerrar k={k} ocupado={ocupado} executar={executar} />}
          </td>
        </tr>
      )}
    </Fragment>
  );
}

const caixa = "space-y-2 rounded-lg border border-border bg-card p-3 text-left";

function FormEditar({
  k,
  ocupado,
  executar,
}: {
  k: CampanhaCentral;
  ocupado: boolean;
  executar: Acao;
}) {
  const editar = useServerFn(editarCampanhaCentralMimo);
  const [nome, setNome] = useState(k.nome),
    [mensagem, setMensagem] = useState(k.mensagem),
    [limite, setLimite] = useState(String(k.limite_diario)),
    [janela, setJanela] = useState<Janela | null | undefined>(undefined),
    [confirmar, setConfirmar] = useState(false);
  const n = Number(limite);
  const limiteOk = Number.isInteger(n) && n >= LIMITE.min && n <= LIMITE.max;
  const problema = mensagem.trim() !== k.mensagem ? problemaMensagem(mensagem) : "";
  const mudou = {
    nome: nome.trim() !== k.nome,
    mensagem: mensagem.trim() !== k.mensagem,
    limite: limiteOk && n !== k.limite_diario,
    janela: janela !== undefined,
  };
  const algo = mudou.nome || mudou.mensagem || mudou.limite || mudou.janela;

  function salvar() {
    executar(async () => {
      await editar({
        data: {
          campanhaId: k.id,
          ...(mudou.nome ? { nome: nome.trim() } : {}),
          ...(mudou.mensagem ? { mensagem: mensagem.trim() } : {}),
          ...(mudou.limite ? { limiteDiario: n } : {}),
          ...(mudou.janela ? { janela: janela ?? null } : {}),
          confirmado: mudou.limite,
        },
      });
      return `"${k.nome}" atualizada.`;
    });
  }

  if (confirmar)
    return (
      <div
        className={cn(caixa, "border-[var(--warning)]/40")}
        role="alertdialog"
        aria-label="Confirmar limite"
      >
        <p>
          Mudar o limite de <strong>{k.limite_diario}</strong> para <strong>{n}/dia</strong>? O
          limite vale para o chip todo (todas as campanhas dele somadas).
          {n > LIMITE.aviso && (
            <strong className="block text-destructive">
              Acima de {LIMITE.aviso}/dia o risco de bloqueio do chip aumenta.
            </strong>
          )}
        </p>
        <div className="flex gap-2">
          <Button size="sm" disabled={ocupado} onClick={salvar}>
            Confirmar e salvar
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={ocupado}
            onClick={() => setConfirmar(false)}
          >
            Voltar
          </Button>
        </div>
      </div>
    );

  return (
    <form
      className={caixa}
      onSubmit={(e) => {
        e.preventDefault();
        if (!algo || problema || (limite !== "" && !limiteOk)) return;
        if (mudou.limite) setConfirmar(true);
        else salvar();
      }}
    >
      <label className="block space-y-1">
        <span className="block">Nome</span>
        <input
          className={mimoCampo}
          value={nome}
          maxLength={120}
          onChange={(e) => setNome(e.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="block">Mensagem (sem preço; precisa oferecer o SAIR)</span>
        <textarea
          className={cn(mimoCampo, "h-40 py-2")}
          value={mensagem}
          maxLength={1500}
          onChange={(e) => setMensagem(e.target.value)}
        />
      </label>
      {problema && <p className="text-destructive">{problema}</p>}
      <label className="block w-40 space-y-1">
        <span className="block">
          Limite por dia ({LIMITE.min} a {LIMITE.max})
        </span>
        <input
          type="number"
          min={LIMITE.min}
          max={LIMITE.max}
          className={mimoCampo}
          value={limite}
          onChange={(e) => setLimite(e.target.value)}
        />
      </label>
      {!limiteOk && (
        <p className="text-destructive">
          Use um limite de {LIMITE.min} a {LIMITE.max}.
        </p>
      )}
      {limiteOk && n > LIMITE.aviso && (
        <p className="text-[var(--warning)]">
          Acima de {LIMITE.aviso}/dia o risco de bloqueio aumenta.
        </p>
      )}
      <MimoRecolhivel
        titulo={`Janela de envio: ${descreverJanela(janela === undefined ? k.janela : janela)}`}
      >
        <FormJanela atual={k.janela} ocupado={ocupado} salvar={(j) => setJanela(j)} />
        <p className="text-muted-foreground">A janela escolhida é gravada ao salvar a campanha.</p>
      </MimoRecolhivel>
      <Button size="sm" type="submit" disabled={ocupado || !algo || !!problema || !limiteOk}>
        Salvar alterações
      </Button>
    </form>
  );
}

/** Imagem que vai junto do texto, na mesma mensagem. Só muda com a campanha pausada. */
function FormImagem({
  k,
  ocupado,
  executar,
}: {
  k: CampanhaCentral;
  ocupado: boolean;
  executar: Acao;
}) {
  const preparar = useServerFn(prepararImagemCampanhaMimo);
  const gravar = useServerFn(imagemCampanhaMimo);
  const pausada = k.estado === "pausada";

  function enviar(arquivo: File) {
    executar(async () => {
      const mime = arquivo.type;
      if (mime !== "image/jpeg" && mime !== "image/png") throw Error("Use uma imagem JPG ou PNG.");
      if (arquivo.size > IMAGEM_DISPARO_MAX) throw Error("A imagem precisa ter até 5 MB.");
      const p = await preparar({ data: { campanhaId: k.id, mime, tamanho: arquivo.size } });
      const r = await supabase.storage
        .from(BUCKET_IMAGEM_DISPARO)
        .uploadToSignedUrl(p.path, p.token, arquivo, { contentType: mime });
      if (r.error) throw Error("Não foi possível enviar a imagem. Tente de novo.");
      await gravar({ data: { campanhaId: k.id, arquivo: p.arquivo } });
      return `"${k.nome}": imagem salva.`;
    });
  }

  return (
    <div className={caixa}>
      <p>A imagem vai na mesma mensagem, com o texto da campanha como legenda.</p>
      {k.imagemUrl ? (
        <img
          src={k.imagemUrl}
          alt={`Imagem da campanha ${k.nome}`}
          className="max-h-80 rounded-lg border border-border"
        />
      ) : (
        <p className="text-muted-foreground">
          {k.imagem_path ? "Não foi possível abrir a imagem agora." : "Sem imagem: só texto."}
        </p>
      )}
      {!pausada && (
        <p className="text-[var(--warning)]">Pause a campanha para trocar ou tirar a imagem.</p>
      )}
      {pausada && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block space-y-1">
            <span className="block">{k.imagem_path ? "Trocar imagem" : "Escolher imagem"}</span>
            <input
              type="file"
              accept="image/jpeg,image/png"
              className="block text-sm"
              disabled={ocupado}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) enviar(f);
              }}
            />
          </label>
          {k.imagem_path && (
            <Button
              size="sm"
              variant="outline"
              disabled={ocupado}
              onClick={() =>
                executar(async () => {
                  await gravar({ data: { campanhaId: k.id, arquivo: null } });
                  return `"${k.nome}": imagem retirada.`;
                })
              }
            >
              Tirar imagem
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function FormTrocarChip({
  k,
  chips,
  ocupado,
  executar,
}: {
  k: CampanhaCentral;
  chips: Chip[];
  ocupado: boolean;
  executar: Acao;
}) {
  const trocar = useServerFn(trocarChipCampanhaCentralMimo);
  const opcoes = chips.filter((c) => c.id !== k.vinculo_id);
  const [alvo, setAlvo] = useState(opcoes[0]?.id ?? "");
  if (k.estado !== "pausada")
    return <p className={caixa}>Pause a campanha antes de trocar o chip.</p>;
  if (!opcoes.length) return <p className={caixa}>Não há outro chip ativo.</p>;
  return (
    <form
      className={cn(caixa, "flex flex-wrap items-end gap-2")}
      onSubmit={(e) => {
        e.preventDefault();
        const nome = opcoes.find((c) => c.id === alvo)?.nome ?? "outro chip";
        executar(async () => {
          await trocar({ data: { campanhaId: k.id, vinculoId: alvo } });
          return `"${k.nome}" agora envia pelo ${nome}. Ela continua pausada.`;
        });
      }}
    >
      <label className="space-y-1">
        <span className="block">Novo chip</span>
        <select
          className={cn(mimoCampo, "w-48")}
          value={alvo}
          onChange={(e) => setAlvo(e.target.value)}
        >
          {opcoes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
      </label>
      <Button size="sm" type="submit" disabled={ocupado || !alvo}>
        Trocar chip
      </Button>
    </form>
  );
}

function FormMover({
  k,
  outras,
  nomeChip,
  ocupado,
  executar,
}: {
  k: CampanhaCentral;
  outras: CampanhaCentral[];
  nomeChip: (id: string) => string;
  ocupado: boolean;
  executar: Acao;
}) {
  const mover = useServerFn(moverFilaCentralMimo);
  const [destino, setDestino] = useState(outras[0]?.id ?? ""),
    [qtd, setQtd] = useState(String(Math.floor(k.fila / 2)));
  const n = Number(qtd);
  const ok = Number.isInteger(n) && n >= 1 && n <= k.fila && !!destino;
  if (k.fila === 0) return <p className={caixa}>A fila desta campanha está vazia.</p>;
  if (!outras.length)
    return (
      <p className={caixa}>Não há outra campanha aberta. Para outro chip, use Dividir fila.</p>
    );
  return (
    <form
      className={cn(caixa, "flex flex-wrap items-end gap-2")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        const nome = outras.find((o) => o.id === destino)?.nome ?? "";
        executar(async () => {
          const r = await mover({ data: { origemId: k.id, destinoId: destino, quantidade: n } });
          return `${r.movidos} contato(s) passaram de "${k.nome}" para "${nome}".`;
        });
      }}
    >
      <label className="space-y-1">
        <span className="block">Quantos (dos últimos da fila, de {k.fila})</span>
        <input
          type="number"
          min={1}
          max={k.fila}
          className={cn(mimoCampo, "w-28")}
          value={qtd}
          onChange={(e) => setQtd(e.target.value)}
        />
      </label>
      <label className="space-y-1">
        <span className="block">Para a campanha</span>
        <select
          className={cn(mimoCampo, "w-64")}
          value={destino}
          onChange={(e) => setDestino(e.target.value)}
        >
          {outras.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nome} · {nomeChip(o.vinculo_id)}
            </option>
          ))}
        </select>
      </label>
      <Button size="sm" type="submit" disabled={ocupado || !ok}>
        Mover {ok ? n : ""}
      </Button>
    </form>
  );
}

function FormDividir({
  k,
  chips,
  ocupado,
  executar,
}: {
  k: CampanhaCentral;
  chips: Chip[];
  ocupado: boolean;
  executar: Acao;
}) {
  const dividir = useServerFn(dividirFilaCentralMimo);
  const [marcados, setMarcados] = useState<string[]>(
    chips.some((c) => c.id === k.vinculo_id) ? [k.vinculo_id] : [],
  );
  const [confirmar, setConfirmar] = useState(false);
  // Mesma ordem do banco: o chip da campanha primeiro, depois a ordem da central.
  const ordem = chips
    .filter((c) => marcados.includes(c.id))
    .sort((a, b) => (a.id === k.vinculo_id ? -1 : b.id === k.vinculo_id ? 1 : 0));
  const partes = partesDivisao(k.fila, ordem.length);
  const ok = ordem.length >= 2 && ordem.length <= 10 && k.fila >= ordem.length;
  const resumo = ordem.map((c, i) => `${c.nome}: ${partes[i]}`).join(" · ");
  if (k.fila < 2) return <p className={caixa}>A fila tem menos de 2 contatos.</p>;
  return (
    <div className={caixa}>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1">Dividir a fila ({k.fila}) em partes iguais entre</legend>
        {chips.map((c) => (
          <label key={c.id} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={marcados.includes(c.id)}
              disabled={confirmar}
              onChange={(e) =>
                setMarcados(
                  e.target.checked ? [...marcados, c.id] : marcados.filter((x) => x !== c.id),
                )
              }
            />
            {c.nome}
          </label>
        ))}
      </fieldset>
      {ok && <p className="tabular-nums">{resumo}</p>}
      {!confirmar ? (
        <Button size="sm" disabled={ocupado || !ok} onClick={() => setConfirmar(true)}>
          Dividir fila
        </Button>
      ) : (
        <div role="alertdialog" aria-label="Confirmar divisão" className="space-y-2">
          <p>
            Confirma? Cada chip que não é o desta campanha ganha uma campanha nova,{" "}
            <strong>pausada</strong>, com o mesmo texto, limite ({k.limite_diario}/dia) e janela.
            Nada é enviado até você clicar em Iniciar envio.
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={ocupado}
              onClick={() =>
                executar(async () => {
                  const r = await dividir({
                    data: { campanhaId: k.id, vinculos: ordem.map((c) => c.id), confirmado: true },
                  });
                  return `Fila dividida: ${r.partes.map((p) => p.na_fila).join(" + ")}. Novas campanhas pausadas.`;
                })
              }
            >
              Confirmar divisão
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={ocupado}
              onClick={() => setConfirmar(false)}
            >
              Voltar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function FormEncerrar({
  k,
  ocupado,
  executar,
}: {
  k: CampanhaCentral;
  ocupado: boolean;
  executar: Acao;
}) {
  const encerrar = useServerFn(encerrarCampanhaCentralMimo);
  const [texto, setTexto] = useState("");
  const ok = texto.trim().toUpperCase() === "ENCERRAR";
  return (
    <form
      className={cn(caixa, "border-destructive/30")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        executar(async () => {
          const r = await encerrar({ data: { campanhaId: k.id, confirmado: true } });
          return `"${k.nome}" encerrada. ${r.liberados} contato(s) saíram da fila.`;
        });
      }}
    >
      <p>
        Encerrar "{k.nome}": ela não envia mais. Os {k.fila} contato(s) ainda na fila saem dela e
        ficam livres para uma campanha futura; o histórico de envios fica. Para confirmar, digite{" "}
        <strong>ENCERRAR</strong>.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <input
          aria-label="Digite ENCERRAR para confirmar"
          className={cn(mimoCampo, "w-40")}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <Button size="sm" type="submit" variant="destructive" disabled={ocupado || !ok}>
          Encerrar campanha
        </Button>
      </div>
    </form>
  );
}
