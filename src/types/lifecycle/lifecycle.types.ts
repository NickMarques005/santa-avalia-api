import { Types } from "mongoose";

/**
 * Campos para soft-delete (remoção lógica).
 */
export interface SoftDeleteFields {
  isDeleted?: boolean;
  deletedAt?: Date | string | null;
  deletedBy?: Types.ObjectId | null;
}

/**
 * Campos para arquivamento (ocultar do fluxo usual mas manter histórico).
 */
export interface ArchiveFields {
  isArchived?: boolean;
  archivedAt?: Date | string | null;
  archivedBy?: Types.ObjectId | null;
  archiveReason?: string | null;
}

/**
 * Combinação útil para modelos que precisam dos dois comportamentos.
 */
export type LifecycleFields = SoftDeleteFields & ArchiveFields;

/**
 * Helper genérico para usar em tipos de documento
 */
export type WithLifecycle<T> = T & LifecycleFields;

/**
 * Campo de disponibilidade — acompanha soft-delete mesmo em modelos sem
 * arquivamento (ver softDeletePlugin).
 */
export interface AvailabilityFields {
  isActive?: boolean;
}

/**
 * Para modelos que só têm soft-delete, sem arquivamento (ex: Discipline de
 * evento — arquivamento é conceito exclusivo de Template).
 */
export type WithSoftDelete<T> = T & SoftDeleteFields & AvailabilityFields;