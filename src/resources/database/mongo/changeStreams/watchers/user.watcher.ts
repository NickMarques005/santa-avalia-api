
import { UserModel } from "@domains/users/models/user.model";
import { userHandlers } from "../handlers/user.handler";
import { watchChangeStream } from "../utils/createChangeStreamWatcher";

export const startUserWatcher = () => {
  watchChangeStream(UserModel, "User", userHandlers, {
    retryTimeoutMs: 3000,
    logPrefix: "[UserWatcher]",
  });
};