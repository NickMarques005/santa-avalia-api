import { IChatMessage } from "@app-types/models/chat-message.model.types";
import {
  ChangeStreamInsertDocument,
  ChangeStreamUpdateDocument,
  ChangeStreamDeleteDocument,
  ChangeStreamDocument,
} from "mongodb";

export const chatMessageHandlers = {
  onInsert: async (change: ChangeStreamInsertDocument<ChangeStreamDocument<IChatMessage>>) => {
    console.log("(ChangeStreams) Nova mensagem:", change.fullDocument);
  },
  onUpdate: async (change: ChangeStreamUpdateDocument<ChangeStreamDocument<IChatMessage>>) => {
    console.log("(ChangeStreams) Mensagem atualizada:", change.documentKey);
  },
  onDelete: async (change: ChangeStreamDeleteDocument<ChangeStreamDocument<IChatMessage>>) => {
    console.log("(ChangeStreams) Mensagem deletada:", change.documentKey);
  },
};
