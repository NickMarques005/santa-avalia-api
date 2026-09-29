import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { taskController } from "../controllers/task.controller";
import { taskDashboardController } from "../controllers/taskDashboard.controller";

/**
 * Rotas flat (`/tasks/...`), NÃO aninhadas em `/events/:eventId/tasks` — o
 * frontend já espera paths fixos como `/tasks/mine`/`/tasks/events` (ver RDN
 * de sincronização). Sem `loadEvent`/`requireEventPermission`/`requireOrganizer`
 * aqui: toda checagem de evento/permissão acontece na camada de service
 * (assertTaskPermissions.helper.ts), já que não há `:eventId` de rota.
 */
const taskRouter = Router();

taskRouter.use(isAuthenticatedMiddleware);
taskRouter.use(requireActiveAccountMiddleware);
taskRouter.use(apiRateLimitMiddleware);

// Rotas estáticas — precisam vir antes de "/:id"
taskRouter.get("/mine", taskDashboardController.listMine);
taskRouter.get("/assigned", taskDashboardController.listAssigned);
taskRouter.get("/events", taskDashboardController.listEvents);
taskRouter.get("/events-pending", taskDashboardController.listEventsPending);
taskRouter.get("/overview-summary", taskDashboardController.getOverviewSummary);
taskRouter.get("/urgent", taskDashboardController.listUrgent);
taskRouter.get("/recent-activity", taskDashboardController.listRecentActivity);

taskRouter.post("/", taskController.createTask);

taskRouter.get("/:id", taskController.getTaskById);
taskRouter.patch("/:id", taskController.updateTask);
taskRouter.patch("/:id/status", taskController.updateTaskStatus);
taskRouter.patch("/:id/checklist/:itemId", taskController.updateTaskChecklistItem);
taskRouter.delete("/:id", taskController.deleteTask);

export default taskRouter;
