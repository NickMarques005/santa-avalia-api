import { Router } from "express";
import { reportScheduleController } from "../controllers/reportSchedule.controller";

/** Mounted em /reports/schedules — auth/rate-limit já aplicados pelo router pai (report.routes.ts). */
const reportScheduleRouter = Router();

reportScheduleRouter.post("/", reportScheduleController.create);
reportScheduleRouter.get("/", reportScheduleController.list);
reportScheduleRouter.patch("/:scheduleId", reportScheduleController.update);
reportScheduleRouter.delete("/:scheduleId", reportScheduleController.remove);

export default reportScheduleRouter;
