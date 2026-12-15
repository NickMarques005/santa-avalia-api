import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { CreateAwardDto, ReorderAwardsDto, UpdateAwardDto } from "../dtos/award.dto";
import type { AwardOwner } from "../repositories/award.repository";
import {
  createAwardService,
  deleteAwardService,
  listAwardsService,
  reorderAwardsService,
  updateAwardService,
} from "../services/award.service";
import {
  publishPresentationAwardsService,
  unpublishPresentationAwardsService,
} from "../services/presentationAwardsPublication.service";

/**
 * Contexto do dono: evento (já carregado por `loadEvent`; escrita checada na rota) ou apresentação (acesso checado
 * aqui). "Publicado" = resultados do evento divulgados / premiação da apresentação divulgada.
 */
const eventContext = (req: Request) => {
  const event = req.event!;
  return {
    owner: { type: "event", id: event.id } as AwardOwner,
    canManage: checkEventPermission(event, req.user!.uid, "canManageEvaluations"),
    published: !!event.lifecycle?.resultsPublishedAt,
  };
};

const presentationContext = async (req: Request, level: "view" | "manage") => {
  const { doc, canManage } = await loadPresentationForActor(req.user!.uid, req.params.id, level);
  return {
    owner: { type: "presentation", id: String(doc._id) } as AwardOwner,
    canManage,
    published: !!doc.awardsPublishedAt,
  };
};

type ContextOf = (req: Request, level: "view" | "manage") => ReturnType<typeof presentationContext>;

const buildController = (contextOf: ContextOf) => ({
  list: asyncHandler(async (req: Request, res: Response) => {
    const ctx = await contextOf(req, "view");
    const data = await listAwardsService(ctx.owner, ctx);
    return handleSuccess({ res, data, type: "awards" });
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const ctx = await contextOf(req, "manage");
    const data = await createAwardService(ctx.owner, CreateAwardDto.parse(req.body), req.user!.uid, ctx.published);
    return handleSuccess({ res, status: 201, message: "Premiação criada", data, type: "award" });
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const ctx = await contextOf(req, "manage");
    const data = await updateAwardService(
      ctx.owner,
      req.params.awardId,
      UpdateAwardDto.parse(req.body),
      req.user!.uid,
      ctx.published,
    );
    return handleSuccess({ res, message: "Premiação atualizada", data, type: "award" });
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const ctx = await contextOf(req, "manage");
    await deleteAwardService(ctx.owner, req.params.awardId, ctx.published);
    return handleSuccess({ res, message: "Premiação removida" });
  }),

  reorder: asyncHandler(async (req: Request, res: Response) => {
    const ctx = await contextOf(req, "manage");
    await reorderAwardsService(ctx.owner, ReorderAwardsDto.parse(req.body).ids, ctx.published);
    return handleSuccess({ res, message: "Ordem atualizada" });
  }),
});

export const eventAwardController = buildController(async (req) => eventContext(req));
export const presentationAwardController = {
  ...buildController(presentationContext),

  publish: asyncHandler(async (req: Request, res: Response) => {
    const data = await publishPresentationAwardsService(req.user!.uid, req.params.id);
    return handleSuccess({ res, message: "Premiação divulgada", data, type: "awards-publication" });
  }),

  unpublish: asyncHandler(async (req: Request, res: Response) => {
    const data = await unpublishPresentationAwardsService(req.user!.uid, req.params.id);
    return handleSuccess({ res, message: "Divulgação retirada", data, type: "awards-publication" });
  }),
};
