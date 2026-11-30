/** Quanto um formulário fica na lixeira antes de a purga diária apagá-lo de vez. */
export const FORM_TRASH_RETENTION_DAYS = 30;
export const FORM_TRASH_RETENTION_MS = FORM_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** "Expiram em breve" na lixeira = faltam no máximo estes dias para a purga. */
export const FORM_TRASH_EXPIRING_SOON_DAYS = 7;

/** Limite de página da listagem da lixeira. */
export const FORM_TRASH_MAX_PAGE_LIMIT = 50;

/** Tamanho do lote ao esvaziar/purgar (cada form libera assets e versões, então não carrega tudo de uma vez). */
export const FORM_TRASH_PURGE_BATCH = 50;
