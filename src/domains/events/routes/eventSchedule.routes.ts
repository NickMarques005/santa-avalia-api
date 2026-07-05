import { Router } from "express";
import { eventScheduleController } from "../controllers/eventSchedule.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireOrganizer } from "@middlewares/requireOrganizer.middleware";

const eventScheduleRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado
eventScheduleRouter.get("/", eventScheduleController.getAllSchedules);
eventScheduleRouter.get("/:scheduleId", eventScheduleController.getScheduleById);

// Geração: requer canEditEvent
eventScheduleRouter.post(
  "/generate",
  loadEvent,
  requireEventPermission("canEditEvent"),
  eventScheduleController.generateSchedules,
);

// Atualização: requer canEditEvent
eventScheduleRouter.patch(
  "/:scheduleId",
  loadEvent,
  requireEventPermission("canEditEvent"),
  eventScheduleController.updateSchedule,
);

// Cancelamento: requer canEditEvent
eventScheduleRouter.patch(
  "/:scheduleId/cancel",
  loadEvent,
  requireEventPermission("canEditEvent"),
  eventScheduleController.cancelSchedule,
);

// Remoção definitiva: apenas organizer
eventScheduleRouter.delete(
  "/:scheduleId",
  loadEvent,
  requireOrganizer,
  eventScheduleController.deleteSchedule,
);

export default eventScheduleRouter;
