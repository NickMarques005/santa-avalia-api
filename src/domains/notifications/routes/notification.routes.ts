import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { notificationController } from "../controllers/notification.controller";

const notificationRouter = Router();

notificationRouter.use(isAuthenticatedMiddleware);

notificationRouter.get("/", notificationController.listNotifications);
notificationRouter.get("/unread-count", notificationController.getUnreadCount);
notificationRouter.patch("/read-all", notificationController.markAllAsRead);
notificationRouter.patch("/read-batch", notificationController.markBatchAsRead);
notificationRouter.patch("/:id/read", notificationController.markAsRead);
notificationRouter.delete("/:id", notificationController.deleteNotification);

export default notificationRouter;
