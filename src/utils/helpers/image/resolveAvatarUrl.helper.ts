export interface ImageRef {
  url: string;
  imageId?: string | null;
}

export interface WithImage {
  image?: ImageRef | null;
}

export interface WithFormSnapshot {
  formSnapshot?: ImageRef | null;
}

/**
 * Deriva um campo `*Url` (nunca persistido) a partir de um campo `image`-like
 * ({ url, imageId }) na leitura — mesma fonte de verdade pra todo entity que
 * guarda imagem nesse formato (Project.image → avatarUrl, Discipline.image →
 * avatarUrl, Form.formSnapshot → formSnapshotUrl, etc.), evitando persistir a
 * URL derivada duas vezes.
 */
function deriveImageUrl<T, K extends keyof T, O extends string>(
  entity: T,
  sourceKey: K,
  outputKey: O,
): T & Record<O, string | null> {
  const source = entity[sourceKey] as unknown as ImageRef | null | undefined;
  return { ...entity, [outputKey]: source?.url ?? null } as T & Record<O, string | null>;
}

export function withAvatarUrl<T extends WithImage>(
  entity: T,
): T & { avatarUrl: string | null } {
  return deriveImageUrl(entity, "image", "avatarUrl");
}

/**
 * Form.formSnapshot (Cloudinary, contexto `form-screenshot` — ver
 * CONTEXT_FOLDER_MAP/CONTEXT_UPLOAD_PERMISSIONS) → formSnapshotUrl. Campo já
 * preparado no model/types; a geração/upload do snapshot em si é tarefa
 * futura — por ora só garante que, quando `formSnapshot` existir, o form
 * formatado sai com `formSnapshotUrl` preenchido.
 */
export function withFormSnapshotUrl<T extends WithFormSnapshot>(
  entity: T,
): T & { formSnapshotUrl: string | null } {
  return deriveImageUrl(entity, "formSnapshot", "formSnapshotUrl");
}

export default withAvatarUrl;
