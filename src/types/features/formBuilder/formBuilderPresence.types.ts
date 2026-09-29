/**
 * Contrato dos eventos de socket de presença do Form Builder — quem tem
 * algum form aberto no editor agora, em toda a plataforma (banner do Form
 * Builder overview, "Sessões de Edição Ativas"). Dedup por form, não por
 * socket: `form-builder:stats:update` expõe quantos FORMS distintos têm
 * pelo menos uma sessão ativa, não quantos sockets/abas estão abertos.
 */
export interface FormBuilderPresenceJoinPayload {
  formId: string;
}

export interface FormBuilderPresenceLeavePayload {
  formId: string;
}

export interface FormBuilderStatsUpdatePayload {
  buildingNowCount: number;
}
