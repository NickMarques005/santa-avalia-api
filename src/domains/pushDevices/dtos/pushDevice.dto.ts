import { z } from "zod";

// Tokens FCM web têm ~150-200 chars; o teto folgado só barra lixo/abuso.
export const RegisterPushDeviceDto = z.object({
  token: z.string().trim().min(20).max(4096),
});

export type RegisterPushDeviceInput = z.infer<typeof RegisterPushDeviceDto>;

export type PushDeviceResponse = {
  id: string;
  deviceName: string;
  deviceType: "desktop" | "mobile";
  lastSeenAt: Date;
  createdAt: Date;
};
