import { UploadContext } from "@app-types/storage/storagePaths.types";
import { UserRoleType } from "@app-types/user/role.types";

// form-screenshot é excluído: geração automática feita apenas pelo sistema
export const CONTEXT_UPLOAD_PERMISSIONS: Record<UserRoleType, UploadContext[]> =
  {
    administrador: [
      "profile",
      "event",
      "discipline",
      "project",
      "project-group-member",
      "form-banner",
      "form-inline",
      "form-reference",
    ],
    gerente: [
      "profile",
      "event",
      "discipline",
      "project",
      "project-group-member",
      "form-banner",
      "form-inline",
      "form-reference",
    ],
    avaliador: ["profile"],
  };
