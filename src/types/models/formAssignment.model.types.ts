import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";

export type FormAssignmentAccessMode = "restricted" | "open";

/** Avaliador vinculado a ESTE FormAssignment (form×projeto), não ao Form em si. */
export interface IFormAssignedEvaluator {
  userId: Types.ObjectId;
  name: string;
  avatarUrl?: string | null;
  role: string;
  /** Horário marcado para esse avaliador nesse vínculo — snapshot copiado pra Evaluation.scheduledAt na criação da Evaluation (Tarefa 4), não aqui. */
  scheduledAt?: Date | null;
  /** Peso deste avaliador na consolidação entre avaliadores — só usado quando EventEvaluationSettings.consolidationMethod === "weightedMean" (Tarefa 4, Fase B). Não confundir com FormAssignment.relativeWeight (peso do vínculo form×projeto). */
  consolidationWeight?: number | null;
}

export interface IFormAssignment {
  formId: Types.ObjectId;
  projectId: Types.ObjectId;
  eventId: Types.ObjectId;
  gradedEvaluators: IFormAssignedEvaluator[];
  accessMode: FormAssignmentAccessMode;
  /** Teto de avaliadores (designados + os que se adicionam) num vínculo `open`. Ausente = padrão (10). */
  openEvaluatorsLimit?: number | null;
  /** Vagas encerradas pela gestão (só `open`): ninguém novo pega a avaliação; quem já está no vínculo segue. `null` = aceitando. */
  openClosedAt?: Date | null;
  openClosedBy?: Types.ObjectId | null;
  /** false = sessão designada é só informativa; validação de horário cai pro período do evento. */
  restrictedToSessionPeriod: boolean;
  /** Vive aqui, não em Form — soma de todos os FormAssignment de um projeto deve ser 100 se algum estiver definido. */
  relativeWeight?: number | null;
}

/** Sem lifecycle plugin — delete é sempre hard-delete direto (RDN 3.4). */
export type FormAssignmentDocument = AuditableDocument<IFormAssignment>;
