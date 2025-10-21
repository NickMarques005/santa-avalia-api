import { ChatMessageModel } from "@domains/chat/message/models/chat-message.model";
import { chatMessageHandlers } from "../handlers/chat-message.handler";
import { watchChangeStream } from "../utils/createChangeStreamWatcher";

export const startChatMessageWatcher = () => {
  watchChangeStream(ChatMessageModel, "Message", chatMessageHandlers, {
    retryTimeoutMs: 3000,
    logPrefix: "[MessageWatcher]",
  });
};