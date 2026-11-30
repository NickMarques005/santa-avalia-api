// types/notifications/notification.model.ts

import { NotificationContentMap, NotificationType } from "@app-types/features/notification/notification.types";
import { Types } from "mongoose";
import { WithDocument } from "../../../types/mongoose/withDocument.types";

/**
 * Representa a notificação como ela é armazenada no banco de dados (MongoDB).
 */
export interface INotification <T extends NotificationType = NotificationType> {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  type: T;
  title: string;
  message?: string;
  read: boolean;
  readAt: Date | null;
  requiresAction: boolean;
  liveOnly?: boolean;
  /** NotificationTrigger da política; ausente nas notificações criadas antes de ser salvo. */
  trigger?: string;
  content: NotificationContentMap[T];
  createdAt: Date;
  updatedAt?: Date;
}

export type NotificationDocument = WithDocument<INotification>;
