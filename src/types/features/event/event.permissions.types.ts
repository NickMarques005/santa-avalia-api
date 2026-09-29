import { EventRole } from "./event.structure.types";

export const EVENT_ROLE_PERMISSIONS = [
  "canEditEvent",        // editar nome, datas, descricao, localizacao
  "canManageMembers",    // convidar e remover membros comuns (nao organizers)
  "canPublish",          // publicar e despublicar o evento
  "canManageSettings",   // alterar configuracoes gerais do evento
  "canGrade",            // avaliar projetos via formularios
  "canManageResources",  // criar, editar e remover projetos, formularios e disciplinas do evento
  "canManageSessions",   // editar sessoes (titulo/descricao/local/isVirtual) e designar vinculos a sessoes
  "canInviteGuests",     // convidar usuarios para o evento
  "canViewActivities",   // visualizar feed de atividades e historico do evento
  "canExportData",       // exportar dados e relatorios do evento
  "canManageEvaluations", // bloquear/desbloquear, marcar no-show, abrir round e descartar avaliacoes de terceiros (Tarefa 4)
  "canGenerateReports",  // gerar/agendar/compartilhar relatorios do evento (RDN Relatorios, secao 5.1)
] as const;

export type EventPermissionKey = (typeof EVENT_ROLE_PERMISSIONS)[number];

/** Permissoes configuráveis para um cargo dentro do evento */
export interface EventRolePermissions {
  canEditEvent: boolean;
  canManageMembers: boolean;
  canPublish: boolean;
  canManageSettings: boolean;
  canGrade?: boolean;
  canManageResources?: boolean;
  canManageSessions?: boolean;
  canInviteGuests?: boolean;
  canViewActivities?: boolean;
  canExportData?: boolean;
  canManageEvaluations?: boolean;
  canGenerateReports?: boolean;
  [customPermission: string]: boolean | undefined;
}

export type EventRolePermissionsMap = Partial<
  Record<EventRole, Partial<EventRolePermissions>>
>;

// "custom" = settings.roles é editável livremente. Qualquer outro valor trava
// a edição manual — settings.roles passa a ser sempre derivado do preset no
// servidor (ver eventSettings.service.ts / defaultEventPermissions.ts).
export const EVENT_PERMISSION_PRESETS = ["default", "open", "strict", "custom"] as const;

export type EventPermissionPreset = (typeof EVENT_PERMISSION_PRESETS)[number];
