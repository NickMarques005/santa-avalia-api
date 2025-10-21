import { IEventGroupChat } from "@app-types/models/event-group-chat.model.types";
import { EventGroupChatModel } from "../models/event-group-chat.model";

export const createEventGroupChat = async (EventGroupChat: Partial<IEventGroupChat>) => {
    return await EventGroupChatModel.create(EventGroupChat);
  }

export const findEventGroupChatById = async (id: string) => {
    return await EventGroupChatModel.findById(id).exec();
  }

export const findEventGroupChatByEvent = async (eventId: string) => {
    return await EventGroupChatModel.find({ eventId })
      .sort({ createdAt: -1 })
      .exec();
  }

export const updateEventGroupChat = async (id: string, update: Partial<IEventGroupChat>) => {
    return await EventGroupChatModel.findByIdAndUpdate(id, update, {
      new: true,
    }).exec();
  }

export const deleteEventGroupChat = async (id: string) => {
    return await EventGroupChatModel.findByIdAndDelete(id).exec();
  }

export const findAccessibleEventGroupChats = async (
    userId: string,
    userRole: string,
    eventId: string
  ) => {
    return await EventGroupChatModel.find({
      eventId,
      $or: [
        { allowedReaderIds: userId },
        { allowedReaderRoles: userRole },
        { isPrivate: false },
      ],
    }).exec();
  }
