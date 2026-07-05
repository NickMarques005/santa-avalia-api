import { EventRole } from "./event.structure.types";

export const EVENT_ROLE_PERMISSIONS = [
  "canEditEvent",        // editar nome, datas, descricao, localizacao
  "canManageMembers",    // convidar e remover membros comuns (nao organizers)
  "canPublish",          // publicar e despublicar o evento
  "canManageSettings",   // alterar configuracoes gerais do evento
  "canGrade",            // avaliar projetos via formularios
  "canManageProjects",   // criar, editar e remover projetos do evento
  "canManageForms",      // criar, editar e publicar formularios do evento
  "canModerateChat",     // moderar mensagens no chat do evento
  "canInviteGuests",     // convidar usuarios para o evento
  "canViewActivities",   // visualizar feed de atividades e historico do evento
  "canExportData",       // exportar dados e relatorios do evento
] as const;

export type EventPermissionKey = (typeof EVENT_ROLE_PERMISSIONS)[number];

/** Permissoes configuráveis para um cargo dentro do evento */
export interface EventRolePermissions {
  canEditEvent: boolean;
  canManageMembers: boolean;
  canPublish: boolean;
  canManageSettings: boolean;
  canGrade?: boolean;
  canManageProjects?: boolean;
  canManageForms?: boolean;
  canModerateChat?: boolean;
  canInviteGuests?: boolean;
  canViewActivities?: boolean;
  canExportData?: boolean;
}

export type EventRolePermissionsMap = Partial<
  Record<EventRole, Partial<EventRolePermissions>>
>;
