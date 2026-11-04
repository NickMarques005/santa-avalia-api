import { z } from "zod";
import { publicLimitField, publicPageField } from "@domains/public/dtos/publicShared.dto";

export const ProfileUsernameParamDto = z.object({
  username: z.string().trim().min(1).max(100),
});

export const ListProfileEventsQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(24),
});
export type ListProfileEventsQuery = z.infer<typeof ListProfileEventsQueryDto>;
