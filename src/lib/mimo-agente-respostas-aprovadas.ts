/**
 * Answers the owner approved in chat on 09/12/2026 for questions the commercial policy config does not
 * cover. Each one is composed by the server (never by the model) and checked before the reviewed policy.
 */
const normal = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export const RESPOSTA_CONSIGNADO_AGENTE =
  "A MiMo não trabalha com consignado. Para revender, você compra os produtos que vai vender.";
export const RESPOSTA_SEM_CNPJ_AGENTE =
  "Pode sim! Aceitamos revendedores sem CNPJ, inclusive quem está começando.";
export const RESPOSTA_MINIMO_REDUZIDO_AGENTE =
  "Tem sim: com pagamento no cartão ou Pix, você pode fazer pedidos a partir de R$ 800,00.";
export const RESPOSTA_DESCONTO_VOLUME_AGENTE =
  "Sim, temos desconto por volume, sob consulta com a equipe comercial.";
// Owner 10/12/2026: boleto is accepted; under the credit policy it depends on the Financeiro's approval.
export const RESPOSTA_BOLETO_AGENTE =
  "Aceitamos boleto sim! O pagamento no boleto passa por uma análise de crédito do nosso financeiro.";
// Owner 10/12/2026: resellers may sell online and on marketplaces.
export const RESPOSTA_VENDA_ONLINE_AGENTE =
  "Pode sim! Você pode revender os produtos MiMo pela internet, inclusive em marketplaces.";
export const RESPOSTA_HOMOLOGADA_AGENTE = "Sim, a MiMo é homologada nas redes.";
export const RESPOSTA_PRAZO_ENTREGA_AGENTE =
  "O prazo de entrega varia de 5 a 10 dias úteis. Para a região Norte, de 10 a 15 dias úteis.";
export const RESPOSTA_ENTREGA_NORTE_AGENTE =
  "Entregamos na região Norte sim! Para lá, o prazo é de 10 a 15 dias úteis.";

// Consignment in the lead's own words (real conversations of 08–10/12/2026): "pagar somente o que eu
// conseguir vender", "revender sem ter que pagar de início", "e se não conseguir vender, o que acontece?".
const consignadoEmOutrasPalavras = new RegExp([
  String.raw`\bpag\w* (?:\w+ ){0,2}(?:so|somente|apenas) (?:o que|oq|oque|o q|os que|depois (?:de|que))\b[^.!?\n]{0,25}\bvend\w*`,
  String.raw`\bpag\w* (?:\w+ ){0,2}depois (?:de|que) (?:eu )?(?:vender|vendo|conseguir vender)\b`,
  String.raw`\bsem (?:ter que |ter de |precisar |precisar de )?pagar (?:\w+ )?(?:de inicio|no inicio|antes|adiantado|na frente|primeiro)\b`,
  String.raw`\be se (?:eu )?nao (?:conseguir |consegui )?vender\b`,
  String.raw`\bdevolv\w* (?:o que|oq|oque|os que|as que) (?:eu )?nao (?:conseguir |consegui )?vend\w*`,
].join("|"));
export function consignadoAgente(texto: string) {
  const t = normal(texto);
  return /\bconsign\w*/.test(t) || consignadoEmOutrasPalavras.test(t);
}

const semCnpj =
  /\b(?:nao tenho|sem|nao possuo|ainda nao tenho|nao tem) (?:um |o )?cnpj\b|\b(?:precis\w*|necessari\w*|obrigatori\w*|tem que|tenho que|exige\w*|e so (?:para|pra)) (?:de |ter |ter um |um )?cnpj\b|\bcnpj (?:e )?(?:obrigatori\w*|necessari\w*)\b|\b(?:pessoa fisica|com cpf|so cpf|so tenho cpf)\b[^.!\n]{0,30}\b(?:pode|posso|consigo|aceita\w*)\b|\b(?:pode|posso|consigo|aceita\w*)\b[^.!\n]{0,30}\b(?:pessoa fisica|com cpf|sem cnpj)\b/;
const minimoMenor =
  /\b(?:tem|existe|aceita\w*|da pra|da para|faz|fazem|consigo|posso|pode) (?:um |algum |pedido |valor |minimo )*(?:menor|abaixo|mais baixo|menos)\b|\b(?:minimo|pedido|valor) (?:mais )?(?:menor|baixo)\b|\b(?:1\.?500|1\.?000|minimo|valor)\b[^.!?\n]{0,25}\b(?:e|eh|ta|esta|fica|achei) (?:muito|mt|bem|meio|um pouco)? ?(?:car[oa]|alto|puxado|salgado|muito)\b/;
const descontoVolume =
  /\bdescont\w*\b[^.!?\n]{0,40}\b(?:volume|quantidade|mais|maior|grande|atacado|caixas?|unidades)\b|\b(?:volume|quantidade|pegar mais|comprar mais|levar mais|maior quantidade)\b[^.!?\n]{0,40}\bdescont\w*\b/;
const homologada = /\bhomologa\w*\b/;
// The lead asking whether they may sell online ("posso vender no Mercado Livre?"), not whether MiMo sells
// online ("vocês vendem pela internet?", a retail question): only the reseller's own verbs count.
const canalOnline =
  /\b(?:pela internet|na internet|internet|online|on line|marketplaces?|mercado ?livre|shopee|amazon|magalu|magazine luiza|americanas|shein|tiktok shop|ifood|e-?commerce|loja virtual|loja online|meu site|site proprio|redes sociais|instagram)\b/;
const vendaPropria = /\b(?:re)?vend(?:er|o|emos|a)\b|\banunci(?:ar|o)\b/;
const permissaoOnline =
  /\b(?:posso|pode|podemos|da pra|da para|deixam|permit\w*|aceita\w*|liberad\w*|autoriza\w*|tem problema|consigo|tudo bem)\b|\?/;
// Asking whether boleto is accepted; a boleto already issued (second copy, overdue, not received) is support.
const boleto = /\bboletos?\b/;
const boletoEmitido =
  /\b(?:segunda via|2a via|2 via|vencid\w*|venceu|recebi|cheg\w*|enviaram|mandaram|atrasad\w*|codigo de barras|linha digitavel|paguei|pago|nota fiscal|meu boleto|o boleto (?:do|da|de) (?:meu|minha)|pedido)\b/;
const prazoEntrega =
  /\bprazo (?:de|da|pra|para) (?:entrega|envio|chegar|chegada)\b|\bquanto tempo (?:demora|leva|levam|demoram)\b|\bem quantos dias\b|\bdemora (?:quanto|quantos dias|muito)\b|\bquantos dias (?:demora|leva|pra chegar|para chegar)\b|\bquando (?:chega|entregam|voces entregam)\b/;
// Northern region (owner 09/12/2026: delivers there, 10 to 15 business days). "Pará" normalizes to the
// preposition "para", so it only counts after "no"/"do"/"estado do"; UFs only in upper case.
const norte =
  /\b(?:regiao norte|norte do pais|acre|amapa|amazonas|rondonia|roraima|tocantins|(?:no|do|estado do) para|manaus|belem|macapa|porto velho|boa vista|rio branco|palmas|santarem)\b/;
const ufNorte = /\b(?:AC|AP|AM|PA|RO|RR|TO)\b/;
const entrega = /\b(?:entreg\w*|envi\w*|mand\w*|cheg\w*|prazo|atendem|despach\w*)\b/;

/** The approved answer for the latest customer block, or null when none applies. */
export function respostaAprovadaAgente(texto: string): string | null {
  const t = normal(texto);
  if (consignadoAgente(t)) return RESPOSTA_CONSIGNADO_AGENTE;
  if (semCnpj.test(t)) return RESPOSTA_SEM_CNPJ_AGENTE;
  if (descontoVolume.test(t)) return RESPOSTA_DESCONTO_VOLUME_AGENTE;
  if (minimoMenor.test(t)) return RESPOSTA_MINIMO_REDUZIDO_AGENTE;
  if (boleto.test(t) && !boletoEmitido.test(t)) return RESPOSTA_BOLETO_AGENTE;
  if (canalOnline.test(t) && vendaPropria.test(t) && permissaoOnline.test(t)) return RESPOSTA_VENDA_ONLINE_AGENTE;
  if (homologada.test(t)) return RESPOSTA_HOMOLOGADA_AGENTE;
  if (entrega.test(t) && (norte.test(t) || ufNorte.test(texto)))
    return RESPOSTA_ENTREGA_NORTE_AGENTE;
  if (prazoEntrega.test(t)) return RESPOSTA_PRAZO_ENTREGA_AGENTE;
  return null;
}
