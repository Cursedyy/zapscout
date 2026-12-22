/** Official influencer form already published at /influenciadores; exact text is also checked by the database. */
export const FORMULARIO_INFLUENCER_AGENTE =
  "Para parceria como influencer, preencha nosso formulário: https://zapscout.com.br/influenciadores";
export const FORMULARIO_REPRESENTANTE_AGENTE =
  "Para ser representante, preencha nosso formulário: https://zapscout.com.br/representantes";

/** Links approved by the owner. Never accept a model- or lead-supplied URL. */
export function formularioAgente(texto: string) {
  const t = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  // "Consultora de vendas" / "consultor comercial": the representative path (simulator 09/12/2026).
  // A "vendedora autônoma" usually buys to resell, so it stays out.
  const representante =
    /\b(?:representantes?|representac(?:ao|oes)|representar|represento|representamos|representa-l[oa]s?)\b/.test(t) ||
    /\bconsultor(?:a|es|as)? (?:de vendas?|comercia(?:l|is))\b/.test(t);
  const influencer =
    /\b(?:influencer|influenciador[ae]?s?|influenciadora|criador(?:a)? de conteudo)\b/.test(t);
  if (representante === influencer) return null;
  // A customer looking for the region's representative is not a candidate.
  if (/\b(?:tem|teria|existe|ha) (?:algum |um |uma )?representantes?\b|\bcontato d[oae]s? representantes?\b|\brepresentantes? (?:para|pra) (?:me |nos )?atender\b/.test(t) &&
    !/\b(?:ser|sou|somos|cadastr\w*|formulario)\b/.test(t))
    return null;
  if (
    /\b(?:nao (?:quero|sou|tenho interesse)|reclamacao|suporte|meu representante|minha representante|falar com|falar ao|telefone d[oa])\b/.test(
      t,
    )
  )
    return null;
  const interesse =
    /\b(?:quero|gostaria|sou|ser|cadastro|cadastrar|formulario|link|interesse|trabalho como|atuo como|(?:trabalho com|faco) representac(?:ao|oes)|represento|representamos|representa-l[oa]s?)\b/.test(
      t,
    ) || /^(?:representante|representacao|representa-l[oa]s?|influencer|influenciador|influenciadora)[!. ?]*$/.test(t);
  if (!interesse) return null;
  return representante
    ? FORMULARIO_REPRESENTANTE_AGENTE
    : FORMULARIO_INFLUENCER_AGENTE;
}
