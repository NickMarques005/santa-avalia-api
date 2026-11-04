import { Router } from "express";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";
import { profileController } from "../../controllers/profile.controller";

const profileRouter = Router();

// A resposta depende de quem pede (dono/visitante) e carrega a flag de privacidade: nunca em cache compartilhado.
profileRouter.use((_req, res, next) => {
  res.setHeader("Vary", "Cookie");
  res.setHeader("Cache-Control", "private, no-store");
  next();
});
profileRouter.use(optionalAuthMiddleware);

// Buscar perfil público do usuário
profileRouter.get("/:username", profileController.getPublicProfile);
profileRouter.get("/:username/stats", profileController.getProfileStats);
profileRouter.get("/:username/events", profileController.listProfileEvents);
profileRouter.get("/:username/disciplines", profileController.listProfileDisciplines);
profileRouter.get("/:username/milestones", profileController.listProfileMilestones);

export default profileRouter;