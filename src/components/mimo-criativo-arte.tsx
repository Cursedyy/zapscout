import { useId, type ReactNode, type Ref } from "react";
import {
  CORES_CRIATIVO,
  FORMATOS_CRIATIVO,
  LINHAS_CRIATIVO,
  POSES_CRIATIVO,
  PRODUTOS_CRIATIVO,
  type Criativo,
  type FormatoCriativo,
  type ProdutoCriativo,
} from "../lib/mimo-criativos-catalogo";

/**
 * Desenha o criativo em SVG puro: a mesma peça serve para a prévia, para o PNG e para o Remotion da skill.
 * Tudo é posicionado no Feed (1080x1350); o Stories é o mesmo desenho 250 px mais baixo, com o fundo
 * esticado, o que deixa texto e botão fora das faixas que o Instagram cobre.
 */
const TOPO = 250;
const ALTURA = 1920;
/** Onde a mesa começa. O cenário da IA é pedido com a superfície nesta mesma altura (60%). */
const MESA = 905;
const LARANJA = "#f4560f";
const AMARELO = "#ffdb45";
const VERDE = "#0b4a3b";
const MARROM = "#4e2116";
const CREME = "#fff8e8";

/** Largura aproximada do texto em Fredoka: o SVG não quebra nem encolhe texto sozinho. */
function larguraTexto(texto: string, tamanho: number) {
  let soma = 0;
  for (const c of texto)
    soma += /[ilj.,!'|:;]/.test(c)
      ? 0.31
      : /[mwMW%@]/.test(c)
        ? 0.86
        : /[A-Z0-9]/.test(c)
          ? 0.66
          : c === " "
            ? 0.27
            : 0.565;
  return soma * tamanho;
}
const caber = (texto: string, largura: number, maximo: number) =>
  Math.min(maximo, (largura / Math.max(1, larguraTexto(texto, 100))) * 100);

/** Quebra em duas linhas de tamanho parecido. */
function duasLinhas(texto: string): [string, string] {
  const palavras = texto.split(" ");
  let melhor: [string, string] = [texto, ""];
  let menor = larguraTexto(texto, 1);
  for (let i = 1; i < palavras.length; i++) {
    const par: [string, string] = [palavras.slice(0, i).join(" "), palavras.slice(i).join(" ")];
    const maior = Math.max(larguraTexto(par[0], 1), larguraTexto(par[1], 1));
    if (maior < menor) [melhor, menor] = [par, maior];
  }
  return melhor;
}

const ALTURA_RELATIVA = {
  display: 1,
  panqueca: 0.98,
  bolo: 0.98,
  geleia: 0.74,
  barrinha: 0.8,
  brinde: 1.04,
};
type Vaga = { id: ProdutoCriativo; x: number; y: number; w: number; h: number; giro: number };

/** Põe os produtos lado a lado, com os baixos um pouco à frente, sem passar da largura. */
function fila(
  ids: readonly ProdutoCriativo[],
  {
    centro,
    base,
    largura,
    altura,
  }: { centro: number; base: number; largura: number; altura: number },
): Vaga[] {
  const itens = ids.map((id) => {
    const { linha, w, h } = PRODUTOS_CRIATIVO[id];
    const alto = altura * ALTURA_RELATIVA[linha];
    return { id, linha, w: (alto * w) / h, h: alto };
  });
  const vao = altura * (ids.length > 3 ? -0.02 : 0.05);
  const total = itens.reduce((s, i) => s + i.w, 0) + vao * (itens.length - 1);
  const k = Math.min(1, largura / total);
  let x = centro - (total * k) / 2;
  let barrinhas = 0;
  const vagas = itens.map((i) => {
    const frente = i.linha === "geleia" || i.linha === "barrinha";
    const y = base - (frente ? 0 : altura * k * 0.05) - i.h * k;
    const giro = i.linha === "barrinha" ? (barrinhas++ % 2 ? 3 : -4) : 0;
    const vaga = { id: i.id, x, y, w: i.w * k, h: i.h * k, giro };
    x += (i.w + vao) * k;
    return { frente, vaga };
  });
  return [...vagas.filter((v) => !v.frente), ...vagas.filter((v) => v.frente)].map((v) => v.vaga);
}

const Estrela = ({ x, y, r, cor }: { x: number; y: number; r: number; cor: string }) => (
  <path
    d={
      Array.from({ length: 10 }, (_, i) => {
        const raio = i % 2 ? r * 0.45 : r;
        const a = (Math.PI * i) / 5 - 1.35;
        return `${i ? "L" : "M"}${x + raio * Math.cos(a)} ${y + raio * Math.sin(a)}`;
      }).join(" ") + "Z"
    }
    fill="none"
    stroke={cor}
    strokeWidth={4}
    strokeLinejoin="round"
  />
);
const Brilho = ({ x, y, r, cor }: { x: number; y: number; r: number; cor: string }) => (
  <path
    fill={cor}
    d={`M${x} ${y - r}Q${x + r * 0.15} ${y - r * 0.15} ${x + r} ${y}Q${x + r * 0.15} ${y + r * 0.15} ${x} ${y + r}Q${x - r * 0.15} ${y + r * 0.15} ${x - r} ${y}Q${x - r * 0.15} ${y - r * 0.15} ${x} ${y - r}Z`}
  />
);
/** Três risquinhos ao lado do título, como nas artes do marketing. */
const Risquinhos = ({ x, y, giro, cor }: { x: number; y: number; giro: number; cor: string }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`} fill={cor}>
    {[-38, 0, 38].map((g) => (
      <ellipse key={g} cx={0} cy={-30} rx={7} ry={19} transform={`rotate(${g})`} />
    ))}
  </g>
);
const Aviao = ({ x, y, cor }: { x: number; y: number; cor: string }) => (
  <g
    transform={`translate(${x} ${y})`}
    fill="none"
    stroke={cor}
    strokeWidth={5}
    strokeLinejoin="round"
    strokeLinecap="round"
  >
    <path d="M0 45L125 0L68 112L46 66Z M46 66L125 0 M46 66L44 100L62 88" />
    <path
      d="M-8 52C-70 60 -120 10 -80 -4S-60 60 -130 44S-190 -10 -196 -26"
      strokeDasharray="13 13"
      opacity={0.7}
    />
  </g>
);

export type CriativoArteProps = {
  criativo: Criativo;
  formato: FormatoCriativo;
  /** Endereço da peça: "logo", "mascote-mochila", "mascote-<pose>" ou o id do produto. */
  imagem: (id: string) => string;
  /** Imagem 9:16 do cenário, quando houver. */
  cenario?: string | null;
  fonte?: string;
  className?: string;
  ref?: Ref<SVGSVGElement>;
};

export function CriativoArte({
  criativo: c,
  formato,
  imagem,
  cenario,
  fonte = "Fredoka",
  className,
  ref,
}: CriativoArteProps) {
  const id = useId();
  const url = (nome: string) => `url(#${id}${nome})`;
  const cor = CORES_CRIATIVO[c.cor];
  const { w, h } = FORMATOS_CRIATIVO[formato];
  const stories = formato === "stories";

  const produtos = (o: Parameters<typeof fila>[1], ids: readonly ProdutoCriativo[] = c.produtos) =>
    fila(ids, o).map((v, i) => (
      <g key={i}>
        <ellipse
          cx={v.x + v.w / 2}
          cy={v.y + v.h - 3}
          rx={v.w * 0.52}
          ry={Math.max(8, v.w * 0.05)}
          fill="#2a1005"
          opacity={0.42}
          filter={url("borrao")}
        />
        <image
          href={imagem(v.id)}
          x={v.x}
          y={v.y}
          width={v.w}
          height={v.h}
          filter={url("sombra")}
          transform={v.giro ? `rotate(${v.giro} ${v.x + v.w / 2} ${v.y + v.h})` : undefined}
        />
      </g>
    ));

  const texto = (
    t: string,
    x: number,
    y: number,
    tamanho: number,
    o: { peso?: number; cor?: string; meio?: boolean } = {},
  ) => (
    <text
      x={x}
      y={y}
      fontSize={tamanho}
      fontWeight={o.peso ?? 500}
      fill={o.cor ?? cor.texto}
      textAnchor={o.meio ? "middle" : "start"}
    >
      {t}
    </text>
  );

  /** Título inclinado com sombra dura. */
  const titulo = (o: {
    x: number;
    y: number;
    largura: number;
    maximo: number;
    /** Centraliza na vertical quando o título fica menor que o espaço. */
    altura?: number;
    meio?: boolean;
    cores?: [string, string];
    sombra?: string;
  }) => {
    const comum = Math.min(...c.titulo.filter(Boolean).map((t) => caber(t, o.largura, o.maximo)));
    const t1 = Math.min(caber(c.titulo[0], o.largura, o.maximo), comum * 1.25);
    const t2 = Math.min(caber(c.titulo[1], o.largura, o.maximo), comum * 1.25);
    const folga = Math.max(0, (o.altura ?? 0) - (t1 * 0.8 + t2 * 1.2)) / 2;
    const y1 = o.y + folga + t1 * 0.8;
    const linhas = [
      { t: c.titulo[0], tam: t1, y: y1, cor: o.cores?.[0] ?? cor.texto },
      { t: c.titulo[1], tam: t2, y: y1 + t2 * 1.02, cor: o.cores?.[1] ?? cor.destaque },
    ];
    const sombra = o.sombra ?? cor.sombra;
    return (
      <g
        transform={`rotate(-3.5 ${o.x} ${o.y + t1})`}
        fontWeight={700}
        textAnchor={o.meio ? "middle" : "start"}
        strokeLinejoin="round"
      >
        {[12, 0].map((dy) =>
          linhas.map((l) => (
            <text
              key={`${dy}${l.y}`}
              x={o.x}
              y={l.y + dy}
              fontSize={l.tam}
              fill={sombra}
              stroke={sombra}
              strokeWidth={l.tam * 0.1}
            >
              {l.t}
            </text>
          )),
        )}
        {linhas.map((l) => (
          <text key={l.y} x={o.x} y={l.y} fontSize={l.tam} fill={l.cor}>
            {l.t}
          </text>
        ))}
      </g>
    );
  };

  const logo = (x: number, y: number) => (
    <g>
      <path
        d={`M${x + 22} ${y + 34}C${x + 14} ${y - 4} ${x + 70} ${y - 8} ${x + 92} ${y + 2}C${x + 120} ${y - 14} ${x + 196} ${y - 12} ${x + 208} ${y + 14}C${x + 242} ${y + 22} ${x + 238} ${y + 74} ${x + 218} ${y + 86}C${x + 208} ${y + 118} ${x + 150} ${y + 120} ${x + 122} ${y + 112}C${x + 84} ${y + 124} ${x + 34} ${y + 116} ${x + 28} ${y + 92}C${x + 4} ${y + 82} ${x + 4} ${y + 46} ${x + 22} ${y + 34}Z`}
        fill="#fffdf7"
      />
      <image href={imagem("logo")} x={x + 28} y={y + 10} width={184} height={88} />
    </g>
  );

  const tag = (o: { fundo: string; cor: string; redondo?: boolean }) => {
    const t = c.tag.toUpperCase();
    // Maiúsculas são mais largas que a média usada em larguraTexto.
    const tam = caber(t, 480, 44);
    const larg = larguraTexto(t, tam) + 84;
    const x = 1034 - larg;
    return (
      <g transform={`rotate(-1.8 ${x + larg / 2} 98)`}>
        <rect x={x} y={56} width={larg} height={86} rx={o.redondo ? 43 : 14} fill={o.fundo} />
        <text
          x={x + larg / 2}
          y={99 + tam * 0.36}
          fontSize={tam}
          fontWeight={700}
          fill={o.cor}
          textAnchor="middle"
        >
          {t}
        </text>
      </g>
    );
  };

  /** Botão laranja com borda de baixo mais escura. x é a esquerda, ou o centro quando `meio`. */
  const botao = (x: number, y: number, larguraMax: number, meio = false) => {
    const tam = caber(c.cta, larguraMax - 180, 48);
    const larg = larguraTexto(c.cta, tam) + 168;
    const esq = meio ? x - larg / 2 : x;
    const fim = esq + larg - 52;
    return (
      <g>
        <rect x={esq} y={y + 9} width={larg} height={108} rx={54} fill="#b5330a" />
        <rect x={esq} y={y} width={larg} height={108} rx={54} fill={url("botao")} />
        <text x={esq + 48} y={y + 54 + tam * 0.35} fontSize={tam} fontWeight={600} fill="#fff">
          {c.cta}
        </text>
        <path
          d={`M${fim - 40} ${y + 54}H${fim}M${fim - 17} ${y + 37}L${fim} ${y + 54}L${fim - 17} ${y + 71}`}
          stroke="#fff"
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </g>
    );
  };

  const fundoCor = (
    <>
      <rect y={-TOPO} width={1080} height={ALTURA} fill={url("fundo")} />
      <rect y={-TOPO} width={1080} height={ALTURA} filter={url("grao")} opacity={0.35} />
    </>
  );
  const mesa = (y: number) => (
    <g>
      <rect y={y} width={1080} height={1700 - y} fill={url("madeira")} />
      <rect y={y} width={1080} height={1700 - y} filter={url("veios")} />
      <rect y={y} width={1080} height={5} fill="#ffe3b5" opacity={0.7} />
    </g>
  );
  const fotoCenario = cenario ? (
    <image
      href={cenario}
      y={-TOPO}
      width={1080}
      height={ALTURA}
      preserveAspectRatio="xMidYMid slice"
    />
  ) : null;
  const rabiscosTopo = stories && (
    <g opacity={0.8}>
      <path
        d="M-10 -190C120 -120 200 -230 330 -190S480 -100 560 -160S700 -130 800 -170"
        fill="none"
        stroke={cor.texto}
        strokeWidth={5}
        strokeDasharray="14 14"
        strokeLinecap="round"
        opacity={0.6}
      />
      <Estrela x={150} y={-90} r={34} cor={cor.destaque} />
      <Estrela x={900} y={-150} r={36} cor={cor.texto} />
      <Brilho x={520} y={-70} r={18} cor={cor.destaque} />
    </g>
  );
  /** Cabeçalho das cenas sem mascote: logo, etiqueta, título no centro e subtítulo. */
  const cabecalho = (
    <>
      {rabiscosTopo}
      {logo(46, 38)}
      {tag({ fundo: AMARELO, cor: MARROM })}
      {titulo({ x: 540, y: 178, largura: 900, maximo: 118, meio: true })}
      <Risquinhos x={48} y={330} giro={-60} cor={cor.destaque} />
      <Risquinhos x={1034} y={236} giro={50} cor={cor.destaque} />
      {texto(c.subtitulo, 540, 478, caber(c.subtitulo, 940, 42), { meio: true })}
    </>
  );

  /** Fundo e cabeçalho da casa: manchas pastel nos cantos, etiqueta, título e subtítulo no centro. */
  const topo = stories ? -TOPO : 0;
  const fim = stories ? ALTURA - TOPO : 1350;
  const sub = caber(c.subtitulo, 820, 40);
  const larguraSub = larguraTexto(c.subtitulo, sub) + 90;
  const etiqueta = c.tag.toUpperCase();
  const tamEtiqueta = caber(etiqueta, 560, 34);
  const larguraEtiqueta = larguraTexto(etiqueta, tamEtiqueta) * 1.12 + 80;
  const casa = (
    <>
      <rect y={-TOPO} width={1080} height={ALTURA} fill={url("fundo")} />
      <g transform={`translate(0 ${topo})`}>
        <path d="M0 0H350C330 110 215 95 190 200S85 345 0 330Z" fill="#fbd97c" />
        <path d="M1080 0H760C775 95 880 85 905 185S985 390 1080 370Z" fill="#f6a3a5" />
      </g>
      <g transform={`translate(0 ${fim})`}>
        <path d="M0 0V-250C95 -265 120 -170 195 -130S300 -70 320 0Z" fill="#9ccaa8" />
        <path d="M1080 0V-280C980 -290 965 -180 890 -140S770 -80 750 0Z" fill="#d8c2ee" />
      </g>
      <Brilho x={50} y={580} r={20} cor="#f2a92c" />
      <Brilho x={1032} y={590} r={24} cor="#f2a92c" />
      {stories && (
        <>
          <Estrela x={540} y={-120} r={30} cor="#f2a92c" />
          <Brilho x={420} y={-70} r={18} cor="#f2a92c" />
          <Brilho x={660} y={-80} r={18} cor="#f2a92c" />
        </>
      )}
      {logo(422, 26)}
      {etiqueta && (
        <g>
          <rect
            x={540 - larguraEtiqueta / 2}
            y={164}
            width={larguraEtiqueta}
            height={66}
            rx={33}
            fill="#fffdf7"
            stroke={LARANJA}
            strokeWidth={5}
          />
          {texto(etiqueta, 540, 197 + tamEtiqueta * 0.36, tamEtiqueta, {
            peso: 700,
            cor: MARROM,
            meio: true,
          })}
        </g>
      )}
      {titulo({ x: 540, y: 258, largura: 860, maximo: 136, altura: 258, meio: true })}
      <Risquinhos x={62} y={440} giro={-60} cor="#f2a92c" />
      <Risquinhos x={1022} y={340} giro={50} cor="#f2a92c" />
      <rect
        x={540 - larguraSub / 2}
        y={540}
        width={larguraSub}
        height={74}
        rx={37}
        fill="#fde6a6"
      />
      {texto(c.subtitulo, 540, 577 + sub * 0.35, sub, { peso: 600, cor: MARROM, meio: true })}
    </>
  );
  const tabua = (x: number, y: number, larg: number) => (
    <g>
      <rect
        x={x + 10}
        y={y + 22}
        width={larg - 20}
        height={34}
        rx={17}
        fill="#2a1005"
        opacity={0.35}
        filter={url("borrao")}
      />
      <rect x={x} y={y} width={larg} height={42} rx={20} fill="#c98a4b" />
      <rect x={x} y={y} width={larg} height={26} rx={13} fill="#eebd83" />
    </g>
  );

  const cenas: Record<Criativo["cena"], () => ReactNode> = {
    vitrine: () => {
      const nome = c.pose ?? "joinha";
      const pose = POSES_CRIATIVO[nome];
      const regioes = c.rotulos.filter(Boolean).slice(0, 2);
      const alto = regioes.length ? 400 : 455;
      const largo = (alto * pose.w) / pose.h;
      const esquerda = pose.lado === "esquerda";
      const livre = 1080 - 2 * 44 - largo - 16;
      const pinos = regioes.map((t) => larguraTexto(t, 36) + 112);
      let x = 540 - (pinos.reduce((s, l) => s + l, 0) + 24 * (regioes.length - 1)) / 2;
      return (
        <>
          {casa}
          {regioes.map((t, i) => {
            const esq = x;
            x += pinos[i] + 24;
            return (
              <g key={i}>
                <rect
                  x={esq}
                  y={634}
                  width={pinos[i]}
                  height={66}
                  rx={33}
                  fill={i ? "#f6a3a5" : "#9ccaa8"}
                />
                <path
                  d={`M${esq + 44} ${690}C${esq + 38} 676 ${esq + 24} 670 ${esq + 24} 658A20 20 0 0 1 ${esq + 64} 658C${esq + 64} 670 ${esq + 50} 676 ${esq + 44} 690Z`}
                  fill={MARROM}
                />
                <circle cx={esq + 44} cy={658} r={8} fill="#fff" />
                {texto(t, esq + 76, 680, 36, { peso: 600, cor: MARROM })}
              </g>
            );
          })}
          {tabua(36, 1100, 1008)}
          <image
            href={imagem(`mascote-${nome}`)}
            x={esquerda ? 44 : 1036 - largo}
            y={1116 - alto}
            width={largo}
            height={alto}
            filter={url("sombra")}
          />
          {produtos({
            centro: esquerda ? 44 + largo + 16 + livre / 2 : 44 + livre / 2,
            base: 1118,
            largura: livre,
            altura: regioes.length ? 370 : 430,
          })}
          {botao(540, 1184, 900, true)}
        </>
      );
    },
    prateleira: () => {
      const meio = Math.ceil(c.produtos.length / 2);
      return (
        <>
          {casa}
          {[c.produtos.slice(0, meio), c.produtos.slice(meio)].map((ids, i) => (
            <g key={i}>
              {tabua(90, 852 + i * 262, 900)}
              {produtos({ centro: 540, base: 866 + i * 262, largura: 820, altura: 216 }, ids)}
            </g>
          ))}
          {botao(540, 1190, 900, true)}
        </>
      );
    },
    mascote: () => {
      const [s1, s2] = duasLinhas(c.subtitulo);
      const sub = Math.min(caber(s1, 470, 44), caber(s2, 470, 44));
      return (
        <>
          {fotoCenario ?? fundoCor}
          {rabiscosTopo}
          <image href={imagem("mascote-mochila")} x={540} y={MESA - 498} width={540} height={500} />
          {!cenario && mesa(MESA)}
          <Aviao x={880} y={205} cor={cor.texto} />
          <Estrela x={950} y={385} r={30} cor={cor.destaque} />
          <Brilho x={1015} y={440} r={16} cor={cor.texto} />
          {logo(52, 42)}
          {tag({ fundo: AMARELO, cor: MARROM })}
          {titulo({ x: 62, y: 200, largura: 600, maximo: 178, altura: 345 })}
          <path d="M112 566C260 530 400 522 540 520C400 532 270 548 150 578Z" fill={cor.texto} />
          <g
            style={{ paintOrder: "stroke" }}
            stroke={cenario ? cor.sombra : "none"}
            strokeWidth={cenario ? 8 : 0}
            strokeLinejoin="round"
          >
            {texto(s1, 66, 640, sub)}
            {texto(s2, 66, 640 + sub * 1.15, sub, { peso: 700 })}
          </g>
          {botao(60, 736, 500)}
          {produtos({ centro: 540, base: 1290, largura: 960, altura: 360 })}
        </>
      );
    },
    balcao: () => {
      const [s1, s2] = duasLinhas(c.subtitulo);
      const sub = Math.min(caber(s1, 440, 46), caber(s2, 440, 46));
      const onda = "M-10 {y}C200 {b} 420 {b} 640 {y}S980 {a} 1090 {a}";
      const curva = (y: number, amp: number) =>
        onda
          .replaceAll("{y}", String(y))
          .replaceAll("{b}", String(y + amp))
          .replaceAll("{a}", String(y - amp));
      return (
        <>
          {fotoCenario ?? (
            <g>
              <rect y={300} width={1080} height={700} fill="#8a5a33" />
              <g filter={url("desfoque")}>
                {[420, 590, 760].map((y, l) => (
                  <g key={y}>
                    <rect y={y} width={1080} height={22} fill="#5b3216" />
                    {Array.from({ length: 13 }, (_, i) => (
                      <rect
                        key={i}
                        x={i * 88 - 10 + l * 24}
                        y={y - 92 + ((i * 7 + l * 5) % 4) * 9}
                        width={62}
                        height={92 - ((i * 7 + l * 5) % 4) * 9}
                        rx={12}
                        fill={
                          ["#e9c48b", "#b8452e", "#f3dfb8", "#7d8f3c", "#d98b34", "#c9a27a"][
                            (i * 5 + l * 3) % 6
                          ]
                        }
                      />
                    ))}
                  </g>
                ))}
                <circle cx={60} cy={560} r={150} fill="#4f7a34" />
                <circle cx={150} cy={480} r={80} fill="#86a94a" />
                {[250, 560, 880].map((x) => (
                  <circle key={x} cx={x} cy={400} r={34} fill="#fff1c4" />
                ))}
              </g>
              {mesa(MESA)}
            </g>
          )}
          <path d={`${curva(425, 26)}V-260H-10Z`} fill={AMARELO} />
          <path d={`${curva(413, 26)}V-260H-10Z`} fill={CREME} />
          <g stroke="#bcd9d3" strokeWidth={2} opacity={0.55}>
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} d={`M0 ${-226 + i * 52}H1080`} />
            ))}
            <path d="M42 -250V395" stroke="#e79a8a" />
          </g>
          {stories && (
            <>
              <path
                d="M-10 -190C140 -110 220 -120 330 -160S500 -110 640 -150"
                fill="none"
                stroke="#4fae9a"
                strokeWidth={5}
                strokeDasharray="14 14"
                strokeLinecap="round"
              />
              <Aviao x={790} y={-200} cor="#4fae9a" />
              <Estrela x={200} y={-60} r={32} cor="#f2a92c" />
            </>
          )}
          {logo(46, 34)}
          {tag({ fundo: VERDE, cor: "#fff", redondo: true })}
          {titulo({
            x: 540,
            y: 166,
            largura: 850,
            maximo: 124,
            meio: true,
            cores: [MARROM, LARANJA],
            sombra: CREME,
          })}
          <Risquinhos x={70} y={262} giro={-60} cor="#f2a92c" />
          <Risquinhos x={1016} y={196} giro={50} cor="#f2a92c" />
          {produtos({ centro: 540, base: 1088, largura: 980, altura: 600 })}
          <path d={`${curva(1128, 22)}V1700H-10Z`} fill={VERDE} />
          {texto(s1, 60, 1222, sub, { peso: 600, cor: "#fff" })}
          {texto(s2, 60, 1222 + sub * 1.2, sub, { peso: 700, cor: AMARELO })}
          {botao(560, 1176, 470)}
          {stories && (
            <>
              <Estrela x={160} y={1440} r={34} cor={AMARELO} />
              <Estrela x={930} y={1470} r={38} cor={AMARELO} />
              <path
                d="M330 1470C450 1430 600 1440 720 1470"
                fill="none"
                stroke="#fff"
                strokeWidth={5}
                strokeDasharray="14 14"
                opacity={0.5}
              />
            </>
          )}
        </>
      );
    },
    agenda: () => {
      const [ano, mes] = c.mes.split("-").map(Number);
      const inicio = new Date(Date.UTC(ano, mes - 1, 1));
      const vazios = inicio.getUTCDay();
      const dias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
      const nomeMes = inicio.toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
      const casa = (i: number) => ({ x: 215 + (i % 7) * 109, y: 746 + Math.floor(i / 7) * 60 });
      const nota = c.rotulos[0] ?? "";
      const tamNota = caber(nota, 430, 40);
      const larguraNota = larguraTexto(nota, tamNota) + 80;
      return (
        <>
          {fundoCor}
          {cabecalho}
          <rect
            x={130}
            y={530}
            width={820}
            height={560}
            rx={34}
            fill="#2a1005"
            opacity={0.25}
            filter={url("borrao")}
            transform="translate(0 22)"
          />
          <rect x={130} y={530} width={820} height={560} rx={34} fill="#fff" />
          <path d="M130 632V564A34 34 0 0 1 164 530H916A34 34 0 0 1 950 564V632Z" fill={LARANJA} />
          {texto(`${nomeMes[0].toUpperCase()}${nomeMes.slice(1)} ${ano}`, 540, 600, 56, {
            peso: 700,
            cor: "#fff",
            meio: true,
          })}
          {[290, 790].map((x) => (
            <rect key={x} x={x - 11} y={502} width={22} height={62} rx={11} fill={MARROM} />
          ))}
          {[..."DSTQQSS"].map((d, i) => (
            <g key={i}>{texto(d, casa(i).x, 688, 36, { peso: 700, cor: LARANJA, meio: true })}</g>
          ))}
          {Array.from({ length: dias }, (_, i) => (
            <g key={i}>
              {texto(String(i + 1), casa(vazios + i).x, casa(vazios + i).y, 36, {
                cor: MARROM,
                meio: true,
              })}
            </g>
          ))}
          {nota && (
            <g transform="rotate(-1.5 420 797)">
              <rect
                x={168}
                y={768}
                width={larguraNota}
                height={70}
                fill="#2a1005"
                opacity={0.2}
                filter={url("borrao")}
              />
              <rect x={168} y={762} width={larguraNota} height={70} fill={AMARELO} />
              {texto(nota, 168 + larguraNota / 2, 797 + tamNota * 0.35, tamNota, {
                peso: 700,
                cor: MARROM,
                meio: true,
              })}
            </g>
          )}
          {produtos({ centro: 540, base: 1148, largura: 960, altura: 300 })}
          {botao(540, 1190, 800, true)}
        </>
      );
    },
    linhas: () => {
      const grupos = new Map<string, ProdutoCriativo[]>();
      for (const p of c.produtos) {
        const nome = LINHAS_CRIATIVO[PRODUTOS_CRIATIVO[p].linha];
        grupos.set(nome, [...(grupos.get(nome) ?? []), p]);
      }
      const lista = [...grupos].slice(0, 4);
      const tons = ["#fbb92c", "#ee7480", "#6fb58f", "#f78f3f"];
      return (
        <>
          {fundoCor}
          {cabecalho}
          {lista.map(([nome, ids], i) => {
            // Duas linhas ocupam a largura toda; com três, a última também.
            const inteiro = lista.length === 2 || (lista.length === 3 && i === 2);
            const linha = lista.length === 2 ? i : Math.floor(i / 2);
            const x = inteiro ? 50 : 50 + (i % 2) * 500;
            const y = 515 + linha * 325;
            const larg = inteiro ? 980 : 480;
            return (
              <g key={nome}>
                <rect x={x} y={y} width={larg} height={305} rx={36} fill={tons[i]} />
                {produtos(
                  {
                    centro: x + larg / 2,
                    base: y + 236,
                    largura: larg - 50,
                    altura:
                      216 /
                      Math.max(...ids.map((p) => ALTURA_RELATIVA[PRODUTOS_CRIATIVO[p].linha])),
                  },
                  ids,
                )}
                <path
                  d={`M${x} ${y + 241}H${x + larg}V${y + 269}A36 36 0 0 1 ${x + larg - 36} ${y + 305}H${x + 36}A36 36 0 0 1 ${x} ${y + 269}Z`}
                  fill={CREME}
                />
                {texto(nome, x + larg / 2, y + 286, 37, { peso: 600, cor: MARROM, meio: true })}
              </g>
            );
          })}
          {botao(540, 1190, 900, true)}
        </>
      );
    },
    rota: () => {
      const caminho =
        "M1140 575C850 555 640 575 640 665S1010 735 1010 845S600 885 330 815S-20 935 110 1035S700 1075 1140 1125";
      const pinos = [
        { x: 640, y: 655, cor: LARANJA },
        { x: 925, y: 812, cor: "#0c6a5b" },
        { x: 250, y: 802, cor: "#c22a1c" },
      ];
      return (
        <>
          {fundoCor}
          <path d="M0 640C300 600 760 690 1080 630V1700H0Z" fill="#7cc06d" />
          <path d="M0 860C340 800 700 900 1080 840V1700H0Z" fill="#69b05c" />
          <rect y={690} width={1080} height={1010} filter={url("grao")} opacity={0.3} />
          {cabecalho}
          <g fill="none" strokeLinecap="round">
            <path d={caminho} stroke="#fff" strokeWidth={94} />
            <path d={caminho} stroke="#59626c" strokeWidth={76} />
            <path d={caminho} stroke={AMARELO} strokeWidth={7} strokeDasharray="30 28" />
          </g>
          {c.rotulos.slice(0, 3).map((r, i) => {
            const { x, y, cor: tom } = pinos[i];
            const larg = larguraTexto(r, 36) + 52;
            const cx = Math.min(x, 1050 - larg / 2);
            return (
              <g key={r}>
                <path
                  d={`M${x} ${y}C${x - 8} ${y - 26} ${x - 32} ${y - 34} ${x - 32} ${y - 56}A32 32 0 0 1 ${x + 32} ${y - 56}C${x + 32} ${y - 34} ${x + 8} ${y - 26} ${x} ${y}Z`}
                  fill={tom}
                />
                <circle cx={x} cy={y - 56} r={13} fill="#fff" />
                <rect
                  x={cx - larg / 2}
                  y={y - 158}
                  width={larg}
                  height={62}
                  rx={24}
                  fill="#fff"
                  filter={url("sombra")}
                />
                {texto(r, cx, y - 114, 36, { peso: 600, cor: MARROM, meio: true })}
              </g>
            );
          })}
          {produtos({ centro: 540, base: 1152, largura: 940, altura: 335 })}
          {botao(540, 1190, 900, true)}
        </>
      );
    },
    kit: () => {
      const faixa = c.rotulos[0] ?? "";
      // Os baixos ficam à direita, embaixo do selo, para ele não tapar rótulo.
      const alto = (p: ProdutoCriativo) => ALTURA_RELATIVA[PRODUTOS_CRIATIVO[p].linha];
      const ordemKit = [...c.produtos].sort((a, b) => alto(b) - alto(a));
      const selo = c.rotulos[1] ?? "";
      const tamFaixa = caber(faixa, 700, 58);
      const larguraFaixa = larguraTexto(faixa, tamFaixa) + 110;
      const nota = [
        c.rotulos.some((r) => r.includes("%")) && "*Desconto arredondado.",
        c.produtos.includes("lancheira") && "Imagem da lancheira meramente ilustrativa.",
      ]
        .filter(Boolean)
        .join(" ");
      const [k1, k2] = selo.includes(" ") ? duasLinhas(selo) : [selo, ""];
      return (
        <>
          {fotoCenario ?? (
            <>
              {fundoCor}
              <g fill={cor.texto} opacity={0.09}>
                {Array.from({ length: 12 }, (_, i) => (
                  <path
                    key={i}
                    d="M540 700L420 -700H660Z"
                    transform={`rotate(${i * 30} 540 700)`}
                  />
                ))}
              </g>
            </>
          )}
          {!cenario && <path d="M-10 880C280 820 760 940 1090 860V1700H-10Z" fill="#fff3da" />}
          {cenario && <rect y={960} width={1080} height={740} fill={url("claro")} />}
          {stories && (
            <>
              <Brilho x={180} y={-90} r={26} cor="#fff" />
              <Brilho x={880} y={-130} r={32} cor="#fff" />
            </>
          )}
          {logo(422, 26)}
          {titulo({ x: 540, y: 176, largura: 940, maximo: 142, meio: true })}
          <Brilho x={120} y={150} r={22} cor="#fff" />
          <Brilho x={960} y={130} r={26} cor="#fff" />
          {faixa && (
            <g transform="rotate(-2.5 540 510)">
              <rect
                x={540 - larguraFaixa / 2}
                y={467}
                width={larguraFaixa}
                height={104}
                rx={52}
                fill="#eba21b"
              />
              <rect
                x={540 - larguraFaixa / 2}
                y={458}
                width={larguraFaixa}
                height={104}
                rx={52}
                fill={AMARELO}
              />
              {texto(faixa, 540, 510 + tamFaixa * 0.35, tamFaixa, {
                peso: 700,
                cor: MARROM,
                meio: true,
              })}
            </g>
          )}
          {produtos({ centro: 540, base: 1045, largura: 960, altura: 430 }, ordemKit)}
          {selo && (
            <g transform="translate(945 622) rotate(-6)">
              <path
                d={Array.from({ length: 73 }, (_, i) => {
                  const a = (i * Math.PI) / 36;
                  const r = 104 + 7 * Math.cos(a * 14);
                  return `${i ? "L" : "M"}${r * Math.cos(a)} ${r * Math.sin(a)}`;
                }).join(" ")}
                fill={AMARELO}
                stroke="#fff"
                strokeWidth={6}
              />
              {texto(k1, 0, k2 ? 4 : 18, caber(k1, 165, 64), {
                peso: 700,
                cor: MARROM,
                meio: true,
              })}
              {k2 && texto(k2, 0, 52, caber(k2, 140, 46), { peso: 700, cor: MARROM, meio: true })}
            </g>
          )}
          {texto(c.subtitulo, 540, 1112, caber(c.subtitulo, 940, 44), {
            peso: 600,
            cor: MARROM,
            meio: true,
          })}
          {c.preco ? (
            <>
              {c.preco.de && (
                <>
                  {texto(`De R$ ${c.preco.de}`, 150, 1172, 36, { cor: MARROM })}
                  <path
                    d={`M142 1162L${158 + larguraTexto(`De R$ ${c.preco.de}`, 36)} 1156`}
                    stroke="#d93c12"
                    strokeWidth={4}
                  />
                </>
              )}
              {texto("R$", 62, 1270, 50, { peso: 700, cor: MARROM })}
              {texto(c.preco.por, 142, 1280, caber(c.preco.por, 370, 122), {
                peso: 700,
                cor: "#dc3f0c",
              })}
              {botao(560, 1168, 470)}
            </>
          ) : (
            botao(540, 1168, 800, true)
          )}
          {nota && texto(nota, 540, 1328, 24, { cor: MARROM, meio: true })}
        </>
      );
    },
  };

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      className={className}
      fontFamily={fonte}
      role="img"
      aria-label={`${FORMATOS_CRIATIVO[formato].nome}: ${c.titulo.join(" ")}. ${c.subtitulo}`}
    >
      <defs>
        <radialGradient id={`${id}fundo`} cx="50%" cy="42%" r="75%">
          <stop offset="0" stopColor={cor.fundo[0]} />
          <stop offset="1" stopColor={cor.fundo[1]} />
        </radialGradient>
        <linearGradient id={`${id}botao`} x2="0" y2="1">
          <stop offset="0" stopColor="#ff7a22" />
          <stop offset="1" stopColor="#ec4b0c" />
        </linearGradient>
        <linearGradient id={`${id}madeira`} x2="0" y2="1">
          <stop offset="0" stopColor="#d79a5c" />
          <stop offset="1" stopColor="#b8743a" />
        </linearGradient>
        <linearGradient id={`${id}claro`} x2="0" y2="1">
          <stop offset="0" stopColor="#fff3da" stopOpacity="0" />
          <stop offset="0.18" stopColor="#fff3da" stopOpacity="0.92" />
        </linearGradient>
        <filter id={`${id}grao`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves={2} seed={4} />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.9 0 0 0 -0.32" />
        </filter>
        <filter id={`${id}veios`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.0035 0.07" numOctaves={4} seed={11} />
          <feColorMatrix values="0 0 0 0 0.38  0 0 0 0 0.17  0 0 0 0 0.04  1.9 0 0 0 -0.72" />
        </filter>
        <filter id={`${id}sombra`} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx={0} dy={10} stdDeviation={10} floodColor="#2a1005" floodOpacity={0.35} />
        </filter>
        <filter id={`${id}borrao`} x="-30%" y="-150%" width="160%" height="400%">
          <feGaussianBlur stdDeviation={9} />
        </filter>
        <filter id={`${id}desfoque`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation={13} />
        </filter>
      </defs>
      <g transform={`translate(0 ${stories ? TOPO : 0})`}>{cenas[c.cena]()}</g>
    </svg>
  );
}
