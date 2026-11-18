// O Postgres manda bigint e numeric como texto (podem passar do limite do JavaScript) e date como data
// sem fuso. Aqui: bigint e numeric viram number (valores de CRM cabem com folga) e date fica como o texto
// "AAAA-MM-DD", para nunca andar um dia por causa do fuso. Valem para o pg (produção) e o PGlite.

export const OID_INT8 = 20;
export const OID_NUMERIC = 1700;
export const OID_DATE = 1082;

export const paraNumero = (valor: string): number => Number(valor);
export const dataComoTexto = (valor: string): string => valor;

export const CONVERSORES_PGLITE = {
  [OID_INT8]: paraNumero,
  [OID_NUMERIC]: paraNumero,
  [OID_DATE]: dataComoTexto,
};
