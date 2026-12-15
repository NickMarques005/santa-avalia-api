import { Document, Types } from "mongoose";
import { UserRoleType } from "@app-types/user/role.types";

/**
 * Política de acesso por e-mail institucional — documento único (`key`), editado pelo admin.
 * As listas de cargos só valem para e-mails FORA dos domínios institucionais.
 */
export interface IAccessPolicy {
  key: "auth_access_policy";
  /** Domínios além do padrão do env (`DEFAULT_INSTITUTIONAL_DOMAIN`), que sempre vale. */
  extraDomains: string[];
  /** Cargos que só criam conta com e-mail institucional. */
  signUpRequired: UserRoleType[];
  /** Cargos que só entram com e-mail institucional (sempre ⊂ signUpRequired). */
  signInRequired: UserRoleType[];
  /** Cargos em que conta externa nasce aguardando aprovação (administrador é obrigatório). */
  approvalRequired: UserRoleType[];
  updatedBy?: string | null;
}

export type AccessPolicyDocument = IAccessPolicy & Document<Types.ObjectId> & { updatedAt?: Date };
