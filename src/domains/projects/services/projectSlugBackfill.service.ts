import { ProjectModel } from "@domains/projects/models/project.model";
import { generateProjectSlug } from "@utils/helpers/generate/generateResourceSlug.helper";

const MAX_ATTEMPTS = 3;

/**
 * Projetos anteriores à feature de slugs (ou inseridos direto no banco) não têm `slug` e, por isso, ficam fora da
 * área pública. Roda no boot: dá slug a quem não tem, idempotente e best-effort (colisão do hash tenta outro).
 */
export async function backfillMissingProjectSlugs(): Promise<number> {
  const rows = await ProjectModel.find({ isDeleted: { $ne: true }, slug: { $not: { $type: "string" } } })
    .select("_id name")
    .lean<{ _id: unknown; name?: string }[]>()
    .exec();

  let filled = 0;
  for (const row of rows) {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await ProjectModel.updateOne({ _id: row._id }, { $set: { slug: generateProjectSlug(row.name ?? "") } }).exec();
        filled++;
        break;
      } catch (err) {
        if ((err as { code?: number })?.code !== 11000 || attempt === MAX_ATTEMPTS) throw err;
      }
    }
  }
  return filled;
}
