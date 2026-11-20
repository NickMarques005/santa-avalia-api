import { UnauthorizedError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { getOrCreate, updatePartial } from "../repositories/formGlobalSettings.repository";
import { UpdateFormGlobalSettingsInput } from "../dtos/formGlobalSettings.dto";
import { IFormGlobalSettings } from "@app-types/models/formGlobalSettings.model.types";

export type FormGlobalSettingsResponse = Omit<IFormGlobalSettings, "userId">;

const toResponse = (doc: IFormGlobalSettings): FormGlobalSettingsResponse => ({
  autoVersioningEnabled: doc.autoVersioningEnabled,
  defaultQuestionsRequired: doc.defaultQuestionsRequired,
  confirmBeforeDeleteQuestion: doc.confirmBeforeDeleteQuestion,
  formSessionOnExit: doc.formSessionOnExit ?? "ask",
  defaultThemeColor: doc.defaultThemeColor,
  defaultShowQuestionNumbers: doc.defaultShowQuestionNumbers,
  defaultOneQuestionPerPage: doc.defaultOneQuestionPerPage,
  defaultScoringMode: doc.defaultScoringMode,
  defaultMaxScore: doc.defaultMaxScore,
  defaultSubmissionMode: doc.defaultSubmissionMode,
  defaultConfirmationMessage: doc.defaultConfirmationMessage,
  defaultNotifyOnSubmission: doc.defaultNotifyOnSubmission,
});

const resolveOrThrow = async (uid?: string | null) => {
  const userId = await resolveUserObjectId(uid);
  if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
  return userId;
};

/** GET — auto-provisiona com defaults se o usuário ainda não tiver configurações globais de form. */
export const getFormGlobalSettingsService = async (uid?: string | null): Promise<FormGlobalSettingsResponse> => {
  const userId = await resolveOrThrow(uid);
  const doc = await getOrCreate(userId);
  return toResponse(doc);
};

export const updateFormGlobalSettingsService = async (
  uid: string | null | undefined,
  updates: UpdateFormGlobalSettingsInput,
): Promise<FormGlobalSettingsResponse> => {
  const userId = await resolveOrThrow(uid);
  const doc = await updatePartial(userId, updates);
  return toResponse(doc);
};

/**
 * Usado pelo throttle de versionamento (`formVersion.service.ts`) — só a
 * flag `autoVersioningEnabled`, sem lançar se o usuário não puder ser
 * resolvido (nesse caso o caminho de versão já falharia por outro motivo
 * antes; aqui tratamos como "não desabilitado" pra não travar a criação por
 * um erro alheio a essa configuração).
 */
export const isAutoVersioningEnabled = async (uid?: string | null): Promise<boolean> => {
  const userId = await resolveUserObjectId(uid ?? null);
  if (!userId) return true;
  const doc = await getOrCreate(userId);
  return doc.autoVersioningEnabled;
};
