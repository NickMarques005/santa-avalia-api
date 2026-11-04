export const ADMIN_REPORT_DEFAULT_PAGE_LIMIT = 12;
export const ADMIN_REPORT_MAX_PAGE_LIMIT = 100;

/** Teto de ids por operação em lote (as listas da tela são paginadas; isto só barra payload absurdo). */
export const ADMIN_REPORT_MAX_BULK_IDS = 500;

/** Janela do gráfico "Geração nos últimos 30 dias". */
export const ADMIN_REPORT_SERIES_DAYS = 30;

/** Fuso das datas do admin (filtro de período e série diária) — o Brasil não tem horário de verão desde 2019. */
export const ADMIN_REPORT_TIMEZONE = "America/Sao_Paulo";
export const ADMIN_REPORT_TZ_OFFSET = "-03:00";

/** Tamanho dos blocos ao esvaziar a lixeira (evita carregar tudo de uma vez). */
export const ADMIN_REPORT_PURGE_BATCH = 200;
