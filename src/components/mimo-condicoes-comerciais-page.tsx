import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Banknote,
  CalendarClock,
  CreditCard,
  FileText,
  Gift,
  MapPin,
  ScrollText,
  ShieldCheck,
  Truck,
  Users,
} from "lucide-react";
import { MimoAviso, MimoCabecalho, MimoIndicador, mimoCartao } from "@/components/mimo-ui";
import { DESCONTO_PIX_BPS, PARCELAS_SEM_JUROS } from "@/lib/mimo-pedido";

// Política de Liberação de Crédito e Condições Comerciais (dezembro/2026), com as decisões do usuário:
// - 02/12/2026: faixa de R$ 3.000,01 a R$ 5.000,00 igual à de R$ 1.500,00 a R$ 3.000,00; sem entrada
//   obrigatória de 30% acima de R$ 5.000,00; nenhuma regra bloqueia o pedido no painel, só informa.
// - 03/12/2026: Pix com 5% permanente e automático; cartão de 1x a 3x sem juros e de 4x a 12x com a taxa repassada.
// - 04/12/2026: política padrão de parcelamento (até 4x em 21/28/35/42 dias, mínimo de R$ 500,00 por
//   parcela; 5x ou 6x só como exceção; prazo médio máximo de 60 dias nas condições excepcionais).
// - 21/12/2026: pedido mínimo da primeira compra baixa de R$ 1.500,00 para R$ 800,00 (análise das conversas:
//   1 venda em 413 leads que ouviram o mínimo antigo). Boleto e Air Fryer continuam a partir de R$ 1.500,00.
// Esta página só informa. As regras aplicadas ao pedido ficam em mimo-politica-credito.ts e mimo-pedido.ts.

const PIX = `${DESCONTO_PIX_BPS / 100}%`;
const MINIMO = "R$ 800,00";
const PISO_BOLETO = "R$ 1.500,00";
const PARCELA_MINIMA = "R$ 500,00";
const VENCIMENTOS_PADRAO = "21, 28, 35 e 42 dias";

type Linha = { titulo: ReactNode; detalhe: ReactNode };

const FORMAS: Linha[] = [
  {
    titulo: "Pix",
    detalhe: `${PIX} de desconto, automático e permanente (não é mais só campanha de dezembro). Pagamento integral antes do faturamento.`,
  },
  {
    titulo: "Cartão de crédito",
    detalhe: `De 1x a ${PARCELAS_SEM_JUROS}x sem juros: a MiMo absorve a taxa da maquininha. De ${PARCELAS_SEM_JUROS + 1}x a 12x a taxa da maquininha é repassada ao cliente. Não há desconto no cartão. Faturar só após a autorização da transação.`,
  },
  {
    titulo: "Transferência bancária",
    detalhe: "Pagamento integral antecipado.",
  },
  {
    titulo: "Boleto",
    detalhe: `Só com cadastro completo e aprovação prévia do Financeiro. Padrão: até 4 parcelas, com vencimentos em ${VENCIMENTOS_PADRAO}, e mínimo de ${PARCELA_MINIMA} por parcela.`,
  },
];

const PARCELAMENTO: Linha[] = [
  { titulo: "Padrão", detalhe: `Até 4 parcelas, com vencimentos em ${VENCIMENTOS_PADRAO}.` },
  { titulo: "Parcela mínima", detalhe: `${PARCELA_MINIMA} por parcela.` },
  {
    titulo: "Prazo ou parcelamento diferenciado",
    detalhe:
      "Precisa estar vinculado a um ticket de compra mais elevado, mediante aprovação da Diretoria.",
  },
  { titulo: "5 ou 6 parcelas", detalhe: "Tratadas como exceção, com validação interna." },
  { titulo: "Condições excepcionais", detalhe: "Respeitar o prazo médio máximo de 60 dias." },
];

const PRIMEIRA_COMPRA: Linha[] = [
  { titulo: "Pedido mínimo", detalhe: `${MINIMO} na primeira compra.` },
  {
    titulo: "Distribuidor Regional",
    detalhe:
      "Tabela de preços própria, com mínimo de R$ 5.000,00 em produtos em todo pedido. No Tira-pedido, escolha o canal Distribuidor Regional.",
  },
  { titulo: `${MINIMO} a R$ 1.499,99`, detalhe: "Pix ou cartão." },
  { titulo: `${PISO_BOLETO} a R$ 5.000,00`, detalhe: "Boleto mediante aprovação de crédito." },
  {
    titulo: "Acima de R$ 5.000,00",
    detalhe:
      "Boleto mediante aprovação de crédito. A entrada de 30% e os boletos fixos de 21 e 28 dias deixaram de ser obrigatórios; uma entrada pode ser combinada e, se houver, precisa ser recebida antes de faturar.",
  },
  { titulo: "Crédito não aprovado", detalhe: "Pagamento integral via Pix ou cartão." },
];

const DOCUMENTOS = [
  "Cartão CNPJ atualizado",
  "Contrato social",
  "Comprovante de inscrição estadual (SINTEGRA/SEFAZ)",
  "Endereço comercial e comprovante",
  "Dados do responsável legal e do responsável financeiro",
  "E-mail comercial e financeiro",
  "Telefone corporativo",
  "Site e Instagram comercial (informar quando não existirem)",
  "Duas referências comerciais: razão social/CNPJ, nome do contato e telefone",
];

const ANALISE = [
  "Regularidade do CNPJ e da inscrição estadual, CNAE e tempo de atividade.",
  "Score, restrições, protestos, capacidade de pagamento, presença comercial e exposição financeira.",
  "As duas referências são verificadas direto com os fornecedores: tempo de relacionamento, volume médio de compras, limite e prazo concedidos, pontualidade, atrasos e títulos vencidos. Tudo fica registrado no cadastro.",
  "Site e Instagram são evidências complementares: a falta deles sozinha não impede a análise, desde que a atividade seja comprovada por outros meios.",
];

const FLUXO = [
  "Cadastro",
  "Análise financeira",
  "Aprovação do crédito",
  "Faturamento",
  "Expedição",
];

function Secao({
  titulo,
  icon: Icon,
  children,
}: {
  titulo: string;
  icon: typeof Banknote;
  children: ReactNode;
}) {
  const id = `mimo-condicoes-${titulo
    .normalize("NFD")
    .replace(/[^\w]+/g, "-")
    .toLowerCase()}`;
  return (
    <section aria-labelledby={id} className={mimoCartao}>
      <h2 id={id} className="flex items-center gap-2 text-lg font-semibold">
        <Icon aria-hidden="true" className="size-5 text-primary" />
        {titulo}
      </h2>
      <div className="mt-4 text-sm">{children}</div>
    </section>
  );
}

function Tabela({ linhas, colunas }: { linhas: Linha[]; colunas: [string, string] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-medium">
              {colunas[0]}
            </th>
            <th scope="col" className="py-2 font-medium">
              {colunas[1]}
            </th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} className="border-b border-border/60 align-top last:border-0">
              <th scope="row" className="whitespace-nowrap py-3 pr-4 font-medium">
                {l.titulo}
              </th>
              <td className="py-3 text-muted-foreground">{l.detalhe}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Lista({ itens }: { itens: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground marker:text-primary">
      {itens.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function MimoCondicoesComerciaisPage({
  veAnaliseCredito = false,
}: {
  veAnaliseCredito?: boolean;
}) {
  return (
    <section
      className="mx-auto max-w-5xl space-y-6 p-4 pb-24 md:p-8 md:pb-24"
      aria-labelledby="mimo-condicoes-titulo"
    >
      <MimoCabecalho
        id="mimo-condicoes-titulo"
        faixa="Comercial"
        titulo="Condições comerciais"
        icon={ScrollText}
        descricao="Política de liberação de crédito e condições comerciais da MiMo para vendas B2B (dezembro de 2026)."
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MimoIndicador rotulo="Pix" valor={`${PIX} off`} />
        <MimoIndicador rotulo="Cartão sem juros" valor={`1x a ${PARCELAS_SEM_JUROS}x`} />
        <MimoIndicador rotulo="Parcelamento padrão" valor="Até 4x" />
        <MimoIndicador rotulo="Mínimo 1ª compra" valor={MINIMO} />
      </dl>

      <MimoAviso tom="atencao">
        Objetivo da política: reduzir a inadimplência, preservar o fluxo de caixa, pulverizar a
        carteira de clientes e incentivar as vendas à vista. No Tira-pedido estas regras aparecem
        como avisos e não impedem salvar, confirmar ou faturar o pedido.
      </MimoAviso>

      <Secao titulo="Formas de pagamento" icon={CreditCard}>
        <Tabela colunas={["Forma", "Condição"]} linhas={FORMAS} />
        <p className="mt-3 text-muted-foreground">
          Liberar o faturamento somente após a confirmação do pagamento ou a autorização da
          transação no cartão.
        </p>
      </Secao>

      <Secao titulo="Prazo e parcelamento" icon={CalendarClock}>
        <Tabela colunas={["Situação", "Condição"]} linhas={PARCELAMENTO} />
      </Secao>

      <Secao titulo="Primeira compra" icon={Banknote}>
        <Tabela colunas={["Valor / situação", "Condição comercial"]} linhas={PRIMEIRA_COMPRA} />
        <p className="mt-3 text-muted-foreground">
          A aprovação cadastral não garante a concessão de crédito.
        </p>
      </Secao>

      <div className="grid gap-6 lg:grid-cols-2">
        <Secao titulo="Cadastro para boleto" icon={FileText}>
          <p className="mb-3 text-muted-foreground">
            Toda venda por boleto depende de cadastro completo e aprovação prévia do Financeiro.
            Solicitar ao cliente:
          </p>
          <Lista itens={DOCUMENTOS} />
        </Secao>

        <Secao titulo="Análise de crédito" icon={ShieldCheck}>
          <p className="mb-3 text-muted-foreground">O Financeiro confere:</p>
          <Lista itens={ANALISE} />
          {veAnaliseCredito && (
            <p className="mt-4">
              <Link
                to="/mimo/analise-credito"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Abrir a Análise de crédito
              </Link>
            </p>
          )}
        </Secao>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Secao titulo="Frete" icon={Truck}>
          <Lista
            itens={[
              "Frete FOB: por conta do cliente.",
              "Pagamento do frete antecipado, salvo condição aprovada pelo Financeiro.",
            ]}
          />
        </Secao>

        <Secao titulo="Brinde" icon={Gift}>
          <Lista
            itens={[`Pedidos acima de ${PISO_BOLETO} ganham 1 Air Fryer, enviada separadamente.`]}
          />
        </Secao>
      </div>

      <Secao titulo="Endereço de entrega" icon={MapPin}>
        <Lista
          itens={[
            "A entrega, à vista ou a prazo, ocorre única e exclusivamente no endereço cadastrado e validado, vinculado ao CNPJ comprador.",
            "Não são aceitos endereços de terceiros ou divergentes.",
            "Alterações exigem atualização documental e nova aprovação financeira antes do faturamento.",
          ]}
        />
      </Secao>

      <Secao titulo="Responsabilidades e aprovação" icon={Users}>
        <Tabela
          colunas={["Quem", "O que faz"]}
          linhas={[
            {
              titulo: "Comercial",
              detalhe: "Passa o contato do responsável do cliente para o Financeiro.",
            },
            {
              titulo: "Financeiro",
              detalhe: "Valida cadastro, referências, risco, limite e prazo.",
            },
            { titulo: "Diretoria", detalhe: "Aprova formalmente as exceções de crédito." },
          ]}
        />
        <ol aria-label="Fluxo de aprovação" className="mt-4 flex flex-wrap items-center gap-2">
          {FLUXO.map((etapa, i) => (
            <li key={etapa} className="flex items-center gap-2">
              <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-sidebar-accent-foreground">
                {i + 1}. {etapa}
              </span>
              {i < FLUXO.length - 1 && (
                <span aria-hidden="true" className="text-muted-foreground">
                  →
                </span>
              )}
            </li>
          ))}
        </ol>
      </Secao>
    </section>
  );
}
