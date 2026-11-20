import type { FormType } from "@app-types/features/form/form.types";

/**
 * Contrato dos eventos de socket de presença do Form Builder.
 * - `form:join`/`form:leave`: quem está com o form aberto no editor agora.
 * - `form-builder:stats:update`: quantos FORMS distintos têm alguém editando (banner do overview).
 * - `form:presence:subscribe`/`unsubscribe` + `form:presence`: quem está editando cada form (avatares nas listas).
 */
export interface FormBuilderPresenceJoinPayload {
  formId: string;
  /** `false` quando o evento desligou a presença no builder: conta no banner, mas não aparece como avatar. */
  showPresence?: boolean;
}

export interface FormBuilderPresenceLeavePayload {
  formId: string;
}

export interface FormBuilderStatsUpdatePayload {
  buildingNowCount: number;
}

export interface FormPresenceActor {
  id: string;
  name: string;
  avatar?: string | null;
}

/** Cliente → servidor (máx. 100 ids por chamada). */
export interface FormPresenceSubscribePayload {
  formIds: string[];
}

/** Servidor → cliente: snapshot completo dos editores de um form (vazio = ninguém). */
export interface FormPresenceUpdatePayload {
  formId: string;
  actors: FormPresenceActor[];
}

/** Um form que o usuário editou e que tem OUTRAS pessoas editando agora (toast "editados agora"). */
export interface FormEditingNowItem {
  formId: string;
  title: string;
  type: FormType;
  eventId?: string | null;
  actors: FormPresenceActor[];
}
