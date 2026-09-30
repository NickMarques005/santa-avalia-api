import { Document, Types } from "mongoose";

export type PushDevicePlatform = "web";

/**
 * Um navegador/dispositivo inscrito em Web Push (token FCM). É por
 * navegador, NÃO por login — por isso não usa `User_Session` (uma sessão por
 * login não representa um destino de push).
 */
export interface IPushDevice {
  userId: Types.ObjectId;
  /** Token FCM (único no sistema — se outro usuário registrar o mesmo token no mesmo navegador, o dono é reatribuído). */
  token: string;
  platform: PushDevicePlatform;
  deviceName: string;
  deviceType: "desktop" | "mobile";
  userAgent: string;
  /** false = token inválido/expirado ou desativado pelo usuário; nunca recebe push. */
  isActive: boolean;
  /** Falhas transitórias consecutivas — zera no primeiro envio bem-sucedido. */
  failureCount: number;
  /** Renovado a cada registro (front renova ~1x/semana) — mantém o token "fresco" e alimenta o TTL de 270 dias. */
  lastSeenAt: Date;
  lastSuccessAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PushDeviceDocument = IPushDevice & Document<Types.ObjectId>;
