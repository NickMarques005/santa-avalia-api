import { RequestHandler, Router } from "express";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventOpen } from "@middlewares/requireEventOpen.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { formBinController } from "../controllers/formBin.controller";
import { requireFormEditorRole } from "../helpers/formEditorRole.helper";

// Mesmo desenho de rotas das lixeiras do admin (`bin`, `bin/batch/restore`, `bin/restore-all`…). Montado antes de
// `/:id` nos dois routers, senão "bin" seria lido como id de formulário.
const buildFormBinRouter = (read: RequestHandler[], write: RequestHandler[]) => {
  const router = Router({ mergeParams: true });

  router.get("/", ...read, formBinController.list);
  router.patch("/batch/restore", ...write, formBinController.restoreMany);
  router.patch("/restore-all", ...write, formBinController.restoreAll);
  router.patch("/:id/restore", ...write, formBinController.restore);
  router.delete("/batch", ...write, formBinController.permanentDeleteMany);
  router.delete("/:id", ...write, formBinController.permanentDelete);
  router.delete("/", ...write, formBinController.emptyBin);

  return router;
};

/** `/forms/bin` — forms individuais do próprio usuário (o escopo do serviço filtra pelo dono). */
export const formLibraryBinRouter = buildFormBinRouter([], []);

/** `/events/:eventId/forms/bin` — quem gerencia recursos; mudanças só com o evento aberto. */
export const formEventBinRouter = buildFormBinRouter(
  [loadEvent, requireEventPermission("canManageResources"), requireFormEditorRole],
  [loadEvent, requireEventOpen, requireEventPermission("canManageResources"), requireFormEditorRole],
);
