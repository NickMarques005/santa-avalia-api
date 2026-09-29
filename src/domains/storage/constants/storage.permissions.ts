import { UploadContext } from "@app-types/storage/storagePaths.types";
import { UserRoleType } from "@app-types/user/role.types";

// form-screenshot: captura client-side (html2canvas-pro, feita pelo dono/editor
// do form no navegador) — liberado pra quem edita forms, mesmo nível de
// form-banner/form-reference. avaliador não edita forms, por isso não recebe.
export const CONTEXT_UPLOAD_PERMISSIONS: Record<UserRoleType, UploadContext[]> =
  {
    administrador: [
      "profile",
      "event",
      "discipline",
      "academic-responsible",
      "project",
      "project-group-member",
      "form-banner",
      "form-screenshot",
      "form-inline",
      "form-reference",
    ],
    gerente: [
      "profile",
      "event",
      "discipline",
      "academic-responsible",
      "project",
      "project-group-member",
      "form-banner",
      "form-screenshot",
      "form-inline",
      "form-reference",
    ],
    avaliador: ["profile"],
  };
