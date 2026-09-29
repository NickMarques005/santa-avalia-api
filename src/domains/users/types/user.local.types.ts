export type FindUsersOpts = {
  search?: string;
  skip?: number;
  limit?: number;
  excludeUid?: string;
  // Ids (Mongo _id) a excluir do resultado — usado pra tirar da busca quem
  // já é membro do evento em questão (ver excludeUserIds em
  // collaborator.controller.ts), evitando sugerir re-adicionar quem já
  // participa.
  excludeUserIds?: string[];
};