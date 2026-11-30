import { findProjectsForBackfillMissingProjectSlugs, updateProjectForBackfillMissingProjectSlugs } from "../repositories/projectSlugBackfill.repository";

const MAX_ATTEMPTS = 3;

/**
 * Projetos anteriores à feature de slugs (ou inseridos direto no banco) não têm `slug` e, por isso, ficam fora da
 * área pública. Roda no boot: dá slug a quem não tem, idempotente e best-effort (colisão do hash tenta outro).
 */
export async function backfillMissingProjectSlugs(): Promise<number> {
  const rows = await findProjectsForBackfillMissingProjectSlugs();

  let filled = 0;
  for (const row of rows) {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await updateProjectForBackfillMissingProjectSlugs(row._id, row.name);
        filled++;
        break;
      } catch (err) {
        if ((err as { code?: number })?.code !== 11000 || attempt === MAX_ATTEMPTS) throw err;
      }
    }
  }
  return filled;
}
