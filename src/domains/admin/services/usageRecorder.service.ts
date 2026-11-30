import { Types } from "mongoose";
import { updateUsageHourlyForBump } from "../repositories/usageRecorder.repository";

const startOfHour = (at: Date) => {
    const hour = new Date(at);
    hour.setUTCMinutes(0, 0, 0);
    return hour;
};

// Nunca lança: métrica de uso não pode derrubar login, requisição nem salvamento de formulário.
const bump = (update: Record<string, unknown>) => {
    updateUsageHourlyForBump(startOfHour(new Date()), update);
};

export const recordLogin = (uid: string) => bump({ $inc: { logins: 1 }, $addToSet: { activeUids: uid } });

export const recordActiveUser = (uid: string) => bump({ $addToSet: { activeUids: uid } });

export const recordFormEdit = (formId: string | Types.ObjectId) => {
    if (!Types.ObjectId.isValid(formId)) return;
    bump({ $addToSet: { editedFormIds: new Types.ObjectId(formId) } });
};
