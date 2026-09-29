import formatEntityId, { FormatOpts } from "./formatEntityId.helpers";

const DEFAULT_OPTS: FormatOpts = { removeV: true, dateToIso: true, deep: true };

/**
 * Fábrica do padrão `doc Mongoose → objeto de resposta` repetido em cada
 * service (formatEntityId + normalização opcional, ex: derivar avatarUrl/
 * formSnapshotUrl a partir de um campo `image`-like — ver
 * resolveAvatarUrl.helper.ts). Cada domínio declara seu próprio formatter
 * (`const fmt = createEntityFormatter<Discipline>(withAvatarUrl)`) em vez de
 * duplicar `formatEntityId(doc, {...}) as T` service a service.
 */
export function createEntityFormatter<T>(transform?: (entity: T) => T) {
  return <R = T>(doc: unknown): R => {
    const formatted = formatEntityId<T>(doc, DEFAULT_OPTS) as T;
    return (transform ? transform(formatted) : formatted) as unknown as R;
  };
}

export default createEntityFormatter;
