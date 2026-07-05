import { UserModel } from "../models/user.model";
import { UserRoleType } from "@app-types/user/role.types";

export type UserAuthInfo = {
  role: UserRoleType;
  status: string;
};

export const getUserRoleByUid = async (
  uid: string,
): Promise<UserAuthInfo | null> => {
  const user = await UserModel.findOne({ uid, isDeleted: false })
    .select("role status")
    .lean();

  if (!user) return null;

  return {
    role: user.role as UserRoleType,
    status: user.status as string,
  };
};
