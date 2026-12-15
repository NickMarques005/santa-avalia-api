import { AccessPolicyModel } from "../models/accessPolicy.model";
import { AccessPolicyRules, DEFAULT_ACCESS_POLICY } from "../helpers/accessPolicy.rules";

const KEY = "auth_access_policy";

/** Auto-provisiona com os defaults no primeiro acesso (`$setOnInsert` + upsert). */
export const getOrCreateAccessPolicy = async () =>
  AccessPolicyModel.findOneAndUpdate(
    { key: KEY },
    { $setOnInsert: { key: KEY, ...DEFAULT_ACCESS_POLICY } },
    { upsert: true, new: true },
  ).lean();

/** Substitui a política inteira (sempre já normalizada). */
export const replaceAccessPolicy = async (policy: AccessPolicyRules, updatedBy: string | null) =>
  AccessPolicyModel.findOneAndUpdate(
    { key: KEY },
    { $set: { ...policy, updatedBy } },
    { upsert: true, new: true },
  ).lean();
