import { NotFoundError } from "@utils/errors";
import { FormModel } from "@domains/forms/models/form.model";
import { getFormVideoPlayback, VideoPlayback } from "@domains/forms/services/formVideoPlayback.service";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { assertCanViewEvaluation } from "./evaluation.service";

/** URL de reprodução de um vídeo do formulário desta avaliação: dono da avaliação ou quem gerencia as do evento. */
export const getEvaluationFormVideoUrlService = async (
    evaluationId: string,
    requesterUid: string,
    videoFile: string,
): Promise<VideoPlayback> => {
    const found = await EvaluationsRepository.findEvaluationById(evaluationId);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    await assertCanViewEvaluation(found, requesterUid);

    const form = await FormModel.findById(found.formId).select("sections").lean();
    return getFormVideoPlayback(form?.sections, videoFile);
};
