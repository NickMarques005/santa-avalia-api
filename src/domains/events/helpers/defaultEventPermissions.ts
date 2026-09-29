import {
  EVENT_ROLE_PERMISSIONS,
  EventRolePermissions,
  EventPermissionPreset,
} from "@app-types/features/event/event.permissions.types";

// canEditEvent/canManageMembers sempre obrigatórios em qualquer role presente
// no mapa (mesmo default explícito, ver comentário abaixo) — o restante das
// permissões é opcional. Espelha exatamente o que RolePermissionsSchema (Zod)
// exige, para o retorno de expandPermissionPreset ser atribuível a
// UpdateEventSettingsInput["roles"] sem gambiarra de cast.
type RolePermissionsMap = Record<
  string,
  Pick<EventRolePermissions, "canEditEvent" | "canManageMembers"> &
    Partial<Omit<EventRolePermissions, "canEditEvent" | "canManageMembers">>
>;

const allTrue = (): RolePermissionsMap[string] =>
  Object.fromEntries(EVENT_ROLE_PERMISSIONS.map((p: string) => [p, true])) as unknown as RolePermissionsMap[string];

/**
 * Default de permissões do evento por cargo (preset "default"/"Padrão").
 * administrador: tudo true. gerente: gerencia membros/evento/recursos,
 * enxerga atividades e exporta dados. avaliador: avalia e enxerga
 * atividades.
 * canEditEvent/canManageMembers sempre explícitos (mesmo false) — o
 * RolePermissionsSchema exige os dois como boolean em qualquer role presente
 * no mapa; omiti-los aqui é o que fazia todo evento novo nascer com
 * roles.avaliador já inválido pro próprio schema do backend.
 */
export const DefaultEventRolePermissions: RolePermissionsMap = {
  administrador: allTrue(),
  gerente: {
    canEditEvent: true,
    canManageMembers: true,
    canManageResources: true,
    canManageSessions: true,
    canViewActivities: true,
    canExportData: true,
    canManageEvaluations: true,
    canGenerateReports: true,
  },
  avaliador: {
    canEditEvent: false,
    canManageMembers: false,
    canGrade: true,
    canViewActivities: true,
  },
};

/**
 * Preset "open"/"Aberto" — avaliadores e gerentes com permissões amplas,
 * ideal pra eventos colaborativos. gerente chega perto do organizador (só
 * falta canManageSettings); avaliador também convida gente e mexe em
 * recursos, além de avaliar.
 */
const OpenEventRolePermissions: RolePermissionsMap = {
  administrador: allTrue(),
  gerente: {
    canEditEvent: true,
    canManageMembers: true,
    canManageResources: true,
    canManageSessions: true,
    canInviteGuests: true,
    canViewActivities: true,
    canExportData: true,
    canGrade: true,
    canPublish: true,
    canManageEvaluations: true,
    canGenerateReports: true,
  },
  avaliador: {
    canEditEvent: false,
    canManageMembers: false,
    canGrade: true,
    canViewActivities: true,
    canManageResources: true,
    canManageSessions: true,
    canInviteGuests: true,
  },
};

/**
 * Preset "strict"/"Restrito" — só organizador/administrador editam o evento
 * em si (canEditEvent/canPublish/canManageSettings ficam de fora pro
 * gerente); gerente ainda gerencia membros e recursos (precisa disso pro
 * trabalho do dia a dia), avaliador fica só com avaliação.
 */
const StrictEventRolePermissions: RolePermissionsMap = {
  administrador: allTrue(),
  gerente: {
    canEditEvent: false,
    canManageMembers: true,
    canManageResources: true,
    canManageSessions: true,
    canViewActivities: true,
    canManageEvaluations: true,
    canGenerateReports: true,
  },
  avaliador: {
    canEditEvent: false,
    canManageMembers: false,
    canGrade: true,
  },
};

/** Preset "custom"/"Personalizado" — nenhum default aplicado, cada cargo fica sem permissão até configuração manual. */
const CustomEventRolePermissions: RolePermissionsMap = {};

const EVENT_PERMISSION_PRESETS: Record<EventPermissionPreset, RolePermissionsMap> = {
  default: DefaultEventRolePermissions,
  open: OpenEventRolePermissions,
  strict: StrictEventRolePermissions,
  custom: CustomEventRolePermissions,
};

/** Expande um preset de permissões em um mapa de roles completo (clonado, seguro pra mutar). */
export function expandPermissionPreset(preset: EventPermissionPreset): RolePermissionsMap {
  return JSON.parse(JSON.stringify(EVENT_PERMISSION_PRESETS[preset]));
}

/* Defaults para todo o settings */
export const DefaultEventSettings = {
  visibility: "private", // padrão seguro
  permissionPreset: "default" as EventPermissionPreset,
  roles: DefaultEventRolePermissions,
  display: {
    showProjects: true,
    showDisciplines: true,
    showMembers: true,
  },
  registration: {
    enabled: false,
    requireApproval: false,
    maxParticipants: null,
    registrationDeadline: null,
    allowDirectAdd: false,
  },
  notifications: {
    emailOnMemberJoined: true,
    emailOnProjectFinalized: true,
    notifyRoles: ["administrador", "gerente"], // padrão sugestão
    pushEnabled: false,
    digestFrequency: "daily",
  },
  evaluation: {
    anonymous: false,
    multipleRounds: 1,
    feedbackVisibleToPublic: false,
    sessionMode: "free",
  },
  submissions: {
    deadline: null,
    allowEditsAfterDeadline: false,
  },
  formBuilder: {
    requiredFields: [],
    allowEditsAfterSubmit: false,
    maxCollaboratorsPerBuild: 3,
  },
  feedback: {
    enabled: false,
    resultsVisibleToAllEvaluators: false,
    allowPublicComments: false,
    anonymousFeedback: false,
  },
  collaboration: {
    presenceEnabled: false,
    showCursors: false,
  },
  reports: {
    allowEvaluatorSelfReports: false,
  },
};
