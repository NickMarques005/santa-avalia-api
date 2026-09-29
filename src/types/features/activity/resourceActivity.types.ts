// Tipagem do "gráfico de atividade de recursos" (EditOverviewResourcePage).
// Espelha `src/features/events/types/edit/resource/resource-activity.types.ts`
// do frontend — lista plana, o agrupamento em buckets é feito no cliente.

export type ResourceActivityPeriodKey = "last7days" | "last30days" | "all";

export type ResourceActivityAction = "created" | "published" | "updated" | "completed" | "generated";

export type ResourceActivityKind = "project" | "form" | "discipline" | "evaluation" | "report";

export interface ResourceActivityEvent {
  id: string;
  kind: ResourceActivityKind;
  action: ResourceActivityAction;
  resourceId: string;
  resourceName: string;
  actorName?: string;
  actorAvatarUrl?: string | null;
  occurredAt: string;
}

export interface ResourceActivityTimelineResponse {
  period: ResourceActivityPeriodKey;
  records: ResourceActivityEvent[];
}
