/** Quanto um relatório fica na lixeira antes de a purga diária apagá-lo de vez. */
export const REPORT_TRASH_RETENTION_DAYS = 30;
export const REPORT_TRASH_RETENTION_MS = REPORT_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** "Expiram em breve" na lixeira = faltam no máximo estes dias para a purga. */
export const REPORT_TRASH_EXPIRING_SOON_DAYS = 7;

/** `requested`/`generating` há mais que isso = travado (mesma régua do `reportRecovery.service`). */
export const REPORT_STUCK_AFTER_MS = 15 * 60 * 1000;

/** Só estes status vão para a lixeira; efêmeros (`ready`/`expired`) têm cleanup próprio e em andamento precisa terminar. */
export const REPORT_TRASHABLE_STATUSES = ["persisted", "failed"] as const;
