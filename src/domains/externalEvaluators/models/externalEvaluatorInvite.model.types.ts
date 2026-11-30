import { Types } from "mongoose";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";
import { EvaluationContextType } from "../../evaluations/models/evaluation.model.types";

// Expirado é derivado de `expiresAt` (e do contexto sair de `in_progress`) — nunca gravado.
export const EXTERNAL_INVITE_STATUSES = ["active", "revoked"] as const;
export type ExternalInviteStatus = (typeof EXTERNAL_INVITE_STATUSES)[number];

/**
 * Alvo liberado no convite. Par projeto×form (não o id do vínculo) porque na apresentação o vínculo é sintético e
 * só nasce com a 1ª avaliação — o par vale igual nos dois contextos.
 */
export interface IExternalInviteTarget {
    /** Project (evento) OU PresentationProject (apresentação). */
    projectId: Types.ObjectId;
    formId: Types.ObjectId;
}

/** Convite de avaliador externo (magic link) — 1 por pessoa. */
export interface IExternalEvaluatorInvite {
    contextType: EvaluationContextType;
    eventId?: Types.ObjectId | null;
    presentationId?: Types.ObjectId | null;
    name: string;
    /** Normalizado em minúsculas. Nunca exposto em telas públicas. */
    email: string;
    /** SHA-256 do token — o token em claro só sai na resposta de criar/regenerar (e no e-mail). */
    tokenHash: string;
    status: ExternalInviteStatus;
    /**
     * Validade opcional definida pelo organizador. Sem ela, o link vale enquanto o contexto está em andamento
     * (encerrar o evento/apresentação já invalida; a prorrogação estende de graça).
     */
    expiresAt?: Date | null;
    /** Vazio = todos os vínculos do contexto. */
    targets: IExternalInviteTarget[];
    accessCount: number;
    lastAccessAt?: Date | null;
    invitedById: Types.ObjectId;
    revokedAt?: Date | null;
    revokedById?: Types.ObjectId | null;
    createdAt?: Date;
    updatedAt?: Date;
}

export type ExternalEvaluatorInviteDocument = AuditableDocument<IExternalEvaluatorInvite>;
