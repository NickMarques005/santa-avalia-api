import { Router } from "express";
import templateDisciplineRouter from "../discipline/routes/templateDiscipline.routes";
import formTemplateRouter from "../form/routes/formTemplate.routes";
import reportTemplateRouter from "../report/routes/reportTemplate.routes";
import { recentTemplatesController } from "../shared/recentTemplates.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";

const templatesRouter = Router();

// GET /templates/recent — combina FormTemplate + TemplateDiscipline + ReportTemplate num só
// feed por lastUsedAt (slider "Usados recentemente" da biblioteca). Montada
// aqui (não em /forms nem /disciplines) porque não é escopo de um tipo só —
// mesmo middleware chain dos dois subrouters, aplicado diretamente.
templatesRouter.get(
  "/recent",
  apiRateLimitMiddleware,
  isAuthenticatedMiddleware,
  requireActiveAccountMiddleware,
  recentTemplatesController.listRecentTemplates,
);

templatesRouter.use("/disciplines", templateDisciplineRouter);
templatesRouter.use("/forms", formTemplateRouter);
templatesRouter.use("/reports", reportTemplateRouter);

export default templatesRouter;