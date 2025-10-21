import { EventRole } from "./event.structure.types";

export const EVENT_ROLE_PERMISSIONS = [
  "canEditEvent",
  "canManageMembers",
  "canPublish",
  "canManageSettings",
  "canGrade",
  "canSubmitProject",
  "canModerateChat",
  "canInviteGuests",
  "canViewActivities",
  "canExportData"
] as const;

export type EventPermissionKey = (typeof EVENT_ROLE_PERMISSIONS)[number];

/** Permissões específicas atribuíveis a um cargo (gerente/administrador) dentro do evento */
export interface EventRolePermissions {
  canEditEvent: boolean;          // editar nome, datas, descrição
  canManageMembers: boolean;      // convidar / remover membros
  canPublish: boolean;            // publicar/despublicar
  canManageSettings: boolean;     // alterar settings gerais
  canGrade?: boolean;             // relevante se houver avaliações
  canSubmitProject?: boolean;     // submeter projetos
  canModerateChat?: boolean;      // moderar mensagens no chat
  canInviteGuests?: boolean;      // convidar usuários
  canViewAnalytics?: boolean;     // visualizar relatórios/analytics do evento
  canViewActivities?: boolean;    // visualizar atividades do evento
  canExportData?: boolean;        // exportar dados / realizar exportações
  [customPermission: string]: boolean | undefined;
}

export type EventRolePermissionsMap = Partial<
  Record<EventRole, Partial<EventRolePermissions>>
>;
