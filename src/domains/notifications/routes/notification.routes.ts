import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { notificationController } from "../controllers/notification.controller";
import pushDeviceRoutes from "@domains/pushDevices/routes/pushDevice.routes";

const notificationRouter = Router();

notificationRouter.use(isAuthenticatedMiddleware);
notificationRouter.use(requireActiveAccountMiddleware);
notificationRouter.use(apiRateLimitMiddleware);

// Web Push (FCM): /api/notifications/push/* — declarado antes das rotas com /:id
notificationRouter.use("/push", pushDeviceRoutes);

notificationRouter.get("/event-progress/unseen", notificationController.listUnseenEventProgress);
notificationRouter.patch("/event-progress/seen", notificationController.markEventProgressSeen);
notificationRouter.get("/popups/unseen", notificationController.listUnseenPopups);

notificationRouter.get("/", notificationController.listNotifications);
notificationRouter.get("/unread-count", notificationController.getUnreadCount);
notificationRouter.get("/:id", notificationController.getNotificationById);
notificationRouter.patch("/read-all", notificationController.markAllAsRead);
notificationRouter.patch("/read-batch", notificationController.markBatchAsRead);
notificationRouter.patch("/:id/read", notificationController.markAsRead);
notificationRouter.delete("/:id", notificationController.deleteNotification);

export default notificationRouter;
