import { UploadContext } from "@app-types/storage/storagePaths.types";
import { UserRoleType } from "@app-types/user/role.types";

// Quem pode enviar vídeo para o formulário: mesmo nível de quem edita forms (form-banner/form-inline). Avaliador não.
export const VIDEO_UPLOAD_ROLES: UserRoleType[] = ["administrador", "gerente"];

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
      "report-logo",
      "presentation",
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
      "report-logo",
      "presentation",
    ],
    avaliador: ["profile"],
  };
