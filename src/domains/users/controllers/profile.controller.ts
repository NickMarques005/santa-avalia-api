import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { UnauthorizedError } from "@utils/errors";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { profileService } from "../services/profile.service";
import { UpdateProfileSchema } from "../dtos/request/profile.dto";
import { ListProfileEventsQueryDto, ProfileUsernameParamDto } from "../dtos/request/profileActivity.dto";
import { getProfileStatsService, listProfileEventsService } from "../services/profileActivity.service";
import { listProfileDisciplinesService, listProfileMilestonesService } from "../services/profileHighlights.service";

export const profileController = {
  updateProfile: asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.uid;
    if (!userId) throw new UnauthorizedError("Você não tem permissão para fazer essa ação. Faça login novamente.");

    const valuesToUpdate = UpdateProfileSchema.parse(req.body);
    const updatedValues = await profileService.updateProfile(userId, valuesToUpdate);

    return handleSuccess({
      res,
      message: "Suas informações de perfil foram atualizadas.",
      data: updatedValues,
    });
  }),

  deleteProfilePicture: asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.uid;
    if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const result = await profileService.deleteProfilePicture(userId);

    return handleSuccess({
      res,
      message: "Imagem de perfil removida com sucesso.",
      data: result,
    });
  }),

  getPublicProfile: asyncHandler(async (req: Request, res: Response) => {
    const { username } = req.params;
    const profile = await profileService.getPublicProfile(username, req.user?.uid);

    return handleSuccess({
      res,
      message: "Perfil encontrado com sucesso.",
      data: profile,
    });
  }),

  getProfileStats: asyncHandler(async (req: Request, res: Response) => {
    const { username } = ProfileUsernameParamDto.parse(req.params);
    const stats = await getProfileStatsService(username, req.user?.uid);
    return handleSuccess({ res, data: stats, type: "profile-stats" });
  }),

  listProfileEvents: asyncHandler(async (req: Request, res: Response) => {
    const { username } = ProfileUsernameParamDto.parse(req.params);
    const query = ListProfileEventsQueryDto.parse(req.query);
    const { items, ...meta } = await listProfileEventsService(username, req.user?.uid, query);
    return handleSuccess({ res, data: items, meta, type: "profile-events" });
  }),

  listProfileDisciplines: asyncHandler(async (req: Request, res: Response) => {
    const { username } = ProfileUsernameParamDto.parse(req.params);
    const items = await listProfileDisciplinesService(username, req.user?.uid);
    return handleSuccess({ res, data: items, type: "profile-disciplines" });
  }),

  listProfileMilestones: asyncHandler(async (req: Request, res: Response) => {
    const { username } = ProfileUsernameParamDto.parse(req.params);
    const items = await listProfileMilestonesService(username, req.user?.uid);
    return handleSuccess({ res, data: items, type: "profile-milestones" });
  }),
};
