import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { notificationController } from "../controllers/notification.controller";

const notificationRouter = Router();

notificationRouter.use(isAuthenticatedMiddleware);

notificationRouter.get("/", notificationController.listNotifications);
notificationRouter.patch("/read-all", notificationController.markAllAsRead);
notificationRouter.patch("/:id/read", notificationController.markAsRead);
notificationRouter.delete("/:id", notificationController.deleteNotification);

export default notificationRouter;
