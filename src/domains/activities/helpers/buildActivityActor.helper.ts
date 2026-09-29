import { ActivityActor } from "@app-types/features/activity/activity.types";

type UserLike = {
  _id: unknown;
  name: string;
  username?: string | null;
  avatar?: string | null;
};

/** Snapshot do ator no momento da atividade — não referência viva ao usuário. */
export const buildActivityActor = (user: UserLike): ActivityActor => ({
  id: String(user._id),
  name: user.name,
  username: user.username ?? undefined,
  avatarUrl: user.avatar || null,
});
