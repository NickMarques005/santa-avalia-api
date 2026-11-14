import { Router } from "express";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireEventNotArchived } from "@middlewares/requireEventNotArchived.middleware";
import { externalInviteController } from "../controllers/externalInvite.controller";

/**
 * Convites de avaliador externo (magic link) — gestão. Ver docs/plans/PLANO_AVALIADOR_EXTERNO.md (X2).
 *  - `eventExternalInviteRouter`        mounted em /events/:eventId/external-invites (gestão de avaliações)
 *  - `presentationExternalInviteRouter` mounted em /presentations/:id/external-invites (acesso "manage" checado no serviço)
 * O bloqueio pós-encerramento fica no serviço (vale igual para os dois contextos).
 */
export const eventExternalInviteRouter = Router({ mergeParams: true });
const canManage = requireEventPermission("canManageEvaluations");

eventExternalInviteRouter.get("/", loadEvent, canManage, externalInviteController.list);
eventExternalInviteRouter.get("/targets", loadEvent, canManage, externalInviteController.targets);
eventExternalInviteRouter.post("/", loadEvent, canManage, requireEventNotArchived, externalInviteController.create);
eventExternalInviteRouter.patch("/:inviteId/revoke", loadEvent, canManage, externalInviteController.revoke);
eventExternalInviteRouter.post("/:inviteId/regenerate", loadEvent, canManage, requireEventNotArchived, externalInviteController.regenerate);

export const presentationExternalInviteRouter = Router({ mergeParams: true });

presentationExternalInviteRouter.get("/", externalInviteController.list);
presentationExternalInviteRouter.get("/targets", externalInviteController.targets);
presentationExternalInviteRouter.post("/", externalInviteController.create);
presentationExternalInviteRouter.patch("/:inviteId/revoke", externalInviteController.revoke);
presentationExternalInviteRouter.post("/:inviteId/regenerate", externalInviteController.regenerate);
