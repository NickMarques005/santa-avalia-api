import { ForbiddenError, NotFoundError } from "@utils/errors";

export type TemplateVisibility = "personal" | "shared" | "global";

export type TemplateAction = "view" | "edit" | "toShared" | "toGlobal" | "archive" | "delete";

export interface TemplatePermissionSubject {
  ownerId?: string | null;
  visibility: TemplateVisibility;
  isEditableByOthers?: boolean;
}

/**
 * Enforcement real da tabela de permissões do RDN de Templates (seção 4.2).
 * Backend é a fonte de verdade — frontend só usa os campos pra esconder/
 * mostrar botões. `actorId` já deve estar resolvido pro mesmo formato de
 * `template.ownerId` (string do _id do Mongo), nunca o uid do Firebase cru.
 *
 * `view` lança NotFoundError (não Forbidden) pra não vazar a existência de
 * um template `personal` de outro usuário; as demais ações lançam
 * ForbiddenError já que nesse ponto o chamador sabe que o template existe.
 */
export function assertTemplatePermission(
  template: TemplatePermissionSubject,
  actorId: string | null | undefined,
  isAdmin: boolean,
  action: TemplateAction,
): void {
  if (isAdmin) return;

  const isOwner = !!actorId && !!template.ownerId && actorId === template.ownerId;

  switch (action) {
    case "view": {
      if (template.visibility !== "personal" || isOwner) return;
      throw new NotFoundError("Template não encontrado.");
    }
    case "edit": {
      if (isOwner || template.isEditableByOthers) return;
      throw new ForbiddenError("Você não tem permissão para editar este template.");
    }
    case "toShared":
    case "archive":
    case "delete": {
      if (isOwner) return;
      throw new ForbiddenError("Só o dono ou um administrador pode realizar esta ação.");
    }
    case "toGlobal": {
      throw new ForbiddenError("Só um administrador pode promover este template a global.");
    }
  }
}
