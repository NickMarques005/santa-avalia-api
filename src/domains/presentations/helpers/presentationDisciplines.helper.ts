import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import { withAvatarUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import type { Discipline } from "@app-types/features/discipline/discipline.types";

const fmt = createEntityFormatter<Discipline>(withAvatarUrl);

/**
 * Disciplinas próprias da apresentação (`Discipline.presentationId`) — mesmo modelo do evento: nascem do zero ou
 * de um template (cópia, nunca vínculo vivo), então editar aqui não mexe no catálogo.
 */
export const loadPresentationDisciplines = async (presentationId: string): Promise<Discipline[]> => {
  const docs = await DisciplineModel.find({ presentationId, isDeleted: false }).sort({ name: 1 }).lean().exec();
  return docs.map((doc) => fmt(doc));
};
