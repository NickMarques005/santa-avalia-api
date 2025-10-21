import {
  ChangeStreamInsertDocument,
  ChangeStreamUpdateDocument,
  ChangeStreamDeleteDocument,
  ChangeStreamDocument,
} from "mongodb";
import { IUser } from "@app-types/models/user.model.types";
import { getSocketIO } from "@resources/socket";

export const userHandlers = {
  onInsert: async (
    change: ChangeStreamInsertDocument<ChangeStreamDocument<IUser>>
  ) => {
    console.log("(ChangeStreams) Novo usuário inserido:", change.fullDocument);
    // Emite evento via socket
    //const io = getSocketIO();
    //io.emit("userCreated", { id: user._id, name: user.name });
  },

  onUpdate: async (
    change: ChangeStreamUpdateDocument<ChangeStreamDocument<IUser>>
  ) => {
    console.log("(ChangeStreams) Usuário atualizado:", change.documentKey);
    //const io = getSocketIO();
    //io.emit("userUpdated", { id: change.documentKey._id });
  },

  onDelete: async (
    change: ChangeStreamDeleteDocument<ChangeStreamDocument<IUser>>
  ) => {
    console.log("(ChangeStreams) Usuário deletado:", change.documentKey);
    //const io = getSocketIO();
    //io.emit("userDeleted", { id: change.documentKey._id });
  },
};
