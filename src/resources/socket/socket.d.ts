import { DecodedIdToken } from "firebase-admin/auth";

declare global {
  namespace SocketIO {
    interface SocketData {
      user?: DecodedIdToken;
    }
  }
}