export const CONSENTIMENTO_TIPOS = [
  'marketing',
  'comunicacoes',
  'cookies_analiticos',
] as const;

export type ConsentimentoTipo = (typeof CONSENTIMENTO_TIPOS)[number];

export const CONSENTIMENTO_VERSAO_ATUAL = 'v1';

export const CONSENTIMENTO_OPCOES: ReadonlyArray<{
  tipo: ConsentimentoTipo;
  label: string;
  descricao: string;
}> = [
  {
    tipo: 'marketing',
    label: 'Comunicações de marketing',
    descricao: 'Promoções, novidades e campanhas da Aldeias Games.',
  },
  {
    tipo: 'comunicacoes',
    label: 'Comunicações do serviço',
    descricao: 'Informações essenciais sobre a conta e os jogos.',
  },
  {
    tipo: 'cookies_analiticos',
    label: 'Cookies analíticos',
    descricao: 'Estatísticas anónimas para melhorar a plataforma.',
  },
];

export interface ConsentimentoResposta {
  tipo: string;
  concedido: boolean;
  versaoTexto: string;
  data: Date;
}

export function mapConsentimentoParaResposta(consentimento: {
  tipo: string;
  concedeu: boolean;
  versaoTexto: string;
  updatedAt: Date;
}): ConsentimentoResposta {
  return {
    tipo: consentimento.tipo,
    concedido: consentimento.concedeu,
    versaoTexto: consentimento.versaoTexto,
    data: consentimento.updatedAt,
  };
}
