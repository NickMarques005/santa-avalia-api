import { IncomingMessage } from "http";
import { socketCookieParser } from "@resources/socket/utils/socketCookieParser";
import { firebaseAuthService } from "@resources/firebase";
import { resolveLiveSession } from "@domains/sessions/internal/resolveLiveSession.internal.service";
import { FormRepository } from "@domains/forms/repositories/form.repository";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import type { AcademicEvent } from "@app-types/features/event/event.types";

export interface FormYjsAuthContext {
  uid: string; // usuário autenticado (via cookie de sessão do Firebase)
  formId: string; // formulário do tipo "event" que o usuário está tentando acessar
  eventId: string; // evento vinculado ao formulário, do qual o usuário deve ser membro
  /** Mesma regra das rotas REST de edição de form (`canManageResources`). Sem ela: vê e tem presença, mas não edita. */
  canEdit: boolean;
}

export type FormYjsAuthResult =
  | { ok: true; context: FormYjsAuthContext }
  | { ok: false; status: number; reason: string };

// Prefixo da URL para os formulários Yjs
export const YJS_FORMS_PATH_PREFIX = "/yjs/forms/";

// Extrai o ID do formulário a partir da URL
export function extractFormIdFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  const [pathname] = url.split("?");
  if (!pathname.startsWith(YJS_FORMS_PATH_PREFIX)) return null;
  const formId = pathname.slice(YJS_FORMS_PATH_PREFIX.length).split("/")[0];
  return formId ? decodeURIComponent(formId) : null;
}

/**
 * Handshake do WS bruto (`ws`, sem o middleware do Socket.io) — reaproveita
 * o mesmo parser de cookie e o mesmo serviço de verificação de sessão que
 * `socketAuthMiddleware` usa (reaproveitar o parser/serviço, não a
 * instância do middleware, que é acoplada à API do Socket.io). Depois de
 * autenticar, confirma que o form é `type:"event"` e que o uid é membro do
 * evento vinculado.
 */
export async function authenticateFormYjsHandshake(request: IncomingMessage): Promise<FormYjsAuthResult> {
  const formId = extractFormIdFromUrl(request.url);
  if (!formId) return { ok: false, status: 400, reason: "formId ausente na URL." };

  const cookies = socketCookieParser(request.headers.cookie || "");
  const sessionCookie = cookies.__session || cookies.session;
  if (!sessionCookie) return { ok: false, status: 401, reason: "Sessão de autenticação não encontrada." };

  let uid: string;
  try {
    const decoded = await firebaseAuthService.sessionCookies.verifySessionCookie(sessionCookie);
    uid = decoded.uid;
  } catch {
    return { ok: false, status: 401, reason: "Sessão inválida ou expirada." };
  }

  if (!(await resolveLiveSession(cookies.__sessionId, uid))) return { ok: false, status: 401, reason: "Sessão encerrada." };

  const form = await FormRepository.findByIdLean(formId);
  if (!form || form.type !== "event" || !form.eventId) {
    return { ok: false, status: 404, reason: "Formulário não encontrado ou não é do tipo 'event'." };
  }

  const eventId = String(form.eventId);
  const event = await AcademicEventModel.findById(eventId)
    .select({ memberIds: 1, organizerIds: 1, "settings.roles": 1, isDeleted: 1, status: 1 })
    .populate({ path: "memberIds", select: "_id uid role" })
    .lean()
    .exec();

  if (!event || (event as { isDeleted?: boolean }).isDeleted === true) {
    return { ok: false, status: 404, reason: "Evento não encontrado." };
  }

  const raw = event as { memberIds?: Array<{ _id?: unknown; uid?: string; role?: string }>; organizerIds?: unknown[]; settings?: unknown };
  const members = raw.memberIds ?? [];
  const isMember = members.some((member) => member?.uid === uid);
  if (!isMember) {
    return { ok: false, status: 403, reason: "Usuário não é membro deste evento." };
  }

  // Mesmo formato de membros que o `loadEvent` monta para `checkEventPermission`.
  const organizerIds = new Set((raw.organizerIds ?? []).map(String));
  const permissionEvent = {
    members: members.map((member) => ({ uid: member.uid ?? "", role: member.role ?? "", isOrganizer: organizerIds.has(String(member._id)) })),
    settings: raw.settings,
  } as unknown as AcademicEvent;
  // Evento encerrado/cancelado: só leitura (mesma trava do `requireEventOpen` nas rotas REST).
  const canEdit =
    !isEventClosedStatus((event as { status?: string }).status) && checkEventPermission(permissionEvent, uid, "canManageResources");

  return { ok: true, context: { uid, formId, eventId, canEdit } };
}
