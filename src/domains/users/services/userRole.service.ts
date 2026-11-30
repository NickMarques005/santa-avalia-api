import { UserRoleType } from "@app-types/user/role.types";
import { findUserForUserRoleByUid } from "../repositories/userRole.repository";

export type UserAuthInfo = {
  role: UserRoleType;
  status: string;
};

export const getUserRoleByUid = async (
  uid: string,
): Promise<UserAuthInfo | null> => {
  const user = await findUserForUserRoleByUid(uid);

  if (!user) return null;

  return {
    role: user.role as UserRoleType,
    status: user.status as string,
  };
};
