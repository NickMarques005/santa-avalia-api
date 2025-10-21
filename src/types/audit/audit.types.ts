/**
 * Campos de auditoria (rastreamento de criação e atualização).
 */
export interface AuditFields {
  createdAt?: string;
  createdBy?: string | null;
  updatedAt?: string;
  updatedBy?: string | null;
}

/**
 * Helper genérico para usar em tipos de documento.
 */
export type WithAudit<T> = T & AuditFields;