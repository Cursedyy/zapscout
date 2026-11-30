/** Datas comerciais de São Paulo compartilhadas pela tela e pelo preload. */
export function periodoInicialMimo(dias: number, agora = Date.now()) {
  const fim = new Date(agora - 3 * 3600000).toISOString().slice(0, 10);
  const inicio = new Date(Date.parse(fim) - (dias - 1) * 86400000).toISOString().slice(0, 10);
  return { inicio, fim, campanha: '', origem: '' as const };
}

/** Dia de hoje em São Paulo (UTC-3, sem horário de verão desde 2019). */
export const hojeMimo = (agora = Date.now()) => new Date(agora - 3 * 3600000).toISOString().slice(0, 10);

/** Mês corrente de São Paulo, do dia 1º até hoje: vira sozinho no início de cada mês. */
export function periodoMesAtualMimo(agora = Date.now()) {
  const fim = hojeMimo(agora);
  return { inicio: `${fim.slice(0, 7)}-01`, fim, campanha: '', origem: '' as const };
}

/** Primeiro e último dia de uma competência (AAAA-MM-01). */
export function limitesMes(competencia: string) {
  const [ano, mes] = competencia.split('-').map(Number);
  const fim = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
  return { inicio: `${competencia.slice(0, 7)}-01`, fim };
}

/** As `quantidade` competências fechadas antes do mês atual, da mais recente para a mais antiga. */
export function mesesAnterioresMimo(quantidade: number, agora = Date.now()) {
  const hoje = hojeMimo(agora);
  let ano = Number(hoje.slice(0, 4)), mes = Number(hoje.slice(5, 7));
  const meses: string[] = [];
  for (let i = 0; i < quantidade; i++) {
    mes--; if (mes === 0) { mes = 12; ano--; }
    meses.push(`${ano}-${String(mes).padStart(2, '0')}-01`);
  }
  return meses;
}
