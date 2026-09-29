/**
 * Snapshot embutido de responsável acadêmico — texto livre, sem FK pra User
 * (mesma filosofia que o antigo academicResponsibleName tinha). `id` e
 * `username` só existem quando o item veio de um membro real do evento
 * selecionado no picker do frontend; criado do zero, ficam ausentes.
 */
export interface AcademicResponsible {
  id?: string | null;
  name: string;
  avatarUrl?: string | null;
  /** Interno — Cloudinary public_id, usado só para mover/limpar temp→definitivo. Não faz parte do contrato do RDN. */
  avatarImageId?: string | null;
  username?: string | null;
}
