import { Types } from "mongoose";
import { WithDocument } from "./generic.model.types";

/**
 * EventSession — materialização persistida de um encontro concreto gerado a
 * partir de um EventPeriodSlot (RDN Sessões do Evento, seção 1). Sem
 * audit/lifecycle plugin — nunca soft-deletada, e não há necessidade de
 * rastrear autor (nasce/é regenerada como efeito colateral de salvar
 * EventPeriod, nunca criada avulsa pelo frontend).
 */
export interface IEventSession {
  eventId: Types.ObjectId;
  /** Regra (EventPeriodSlot.id) que originou esta sessão. */
  slotId: string;
  /** "YYYY-MM-DD" — dia específico da recorrência. */
  date: string;
  startsAt: Date;
  endsAt: Date;
  timezone?: string | null;
  /** Override de exibição — null/ausente = usa o meta do slot. */
  title?: string | null;
  description?: string | null;
  location?: string | null;
  /** Override de exibição — null/ausente = usa slot.meta.isVirtual. */
  isVirtual?: boolean | null;
  /**
   * true quando (slotId, date) deixou de existir na expansão atual do
   * período. Nunca apagada automaticamente se tiver título customizado ou
   * projeto designado (ver eventSessionGeneration.service.ts).
   */
  orphaned: boolean;
  /** Quando a atividade "sessão começou" / "sessão concluída" foi registrada (idempotência da varredura). */
  startedActivityAt?: Date | null;
  completedActivityAt?: Date | null;
}

export type EventSessionDocument = WithDocument<IEventSession>;

/**
 * ProjectSessionAssignment — designação de um FormAssignment (não do
 * projeto inteiro, RDN Sessões do Evento, seção 3) a uma EventSession.
 * `formAssignmentId` é único: um FormAssignment pertence a no máximo 1
 * designação ativa por vez.
 */
export interface IProjectSessionAssignment {
  eventId: Types.ObjectId;
  formAssignmentId: Types.ObjectId;
  eventSessionId: Types.ObjectId;
}

export type ProjectSessionAssignmentDocument =
  WithDocument<IProjectSessionAssignment>;
