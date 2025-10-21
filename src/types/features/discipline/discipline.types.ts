import { WithAudit } from "@app-types/audit/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

export interface DisciplineBase {
  id: string;
  name: string;
  description?: string;
  isTemplate?: boolean;
  templateId?: string;            // referência ao template usado (se houver)
  eventId?: string;               // evento ao qual pertence
}

export type Discipline = WithAudit<WithLifecycle<DisciplineBase>>;