import { findUserByUidLean } from "@domains/users/repositories/user.repository";

export interface ProfileAccess {
  /** `full` = perfil completo; `restricted` = só nome, @username e foto. */
  level: "full" | "restricted";
  isOwner: boolean;
}

/**
 * ÚNICA regra de "quem vê o perfil completo": perfil público → todos; perfil privado → só o dono e o
 * administrador da plataforma. Usada pelos 3 endpoints do perfil (base, stats e eventos).
 */
export const resolveProfileAccess = async (
  viewerUid: string | undefined,
  target: { uid: string; isProfilePrivate?: boolean },
): Promise<ProfileAccess> => {
  const isOwner = Boolean(viewerUid) && viewerUid === target.uid;
  if (isOwner || !target.isProfilePrivate) return { level: "full", isOwner };
  if (!viewerUid) return { level: "restricted", isOwner: false };

  const viewer = await findUserByUidLean(viewerUid);
  return { level: viewer?.role === "administrador" ? "full" : "restricted", isOwner: false };
};
