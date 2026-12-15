import mongoose, { Model, Schema } from "mongoose";
import { AWARD_ICONS, AWARD_OWNER_TYPES, AWARD_RULE_TYPES, type IAward } from "./award.model.types";

const AwardRuleSchema = new Schema(
  {
    type: { type: String, enum: AWARD_RULE_TYPES, default: "manual" },
    minPercentage: { type: Number, default: null, min: 0, max: 100 },
    disciplineIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { _id: false },
);

const AwardSchema = new Schema<IAward>(
  {
    ownerType: { type: String, enum: AWARD_OWNER_TYPES, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    icon: { type: String, enum: AWARD_ICONS, default: "trophy" },
    order: { type: Number, default: 0 },
    rule: { type: AwardRuleSchema, default: () => ({}) },
    includedProjectIds: { type: [Schema.Types.ObjectId], default: [] },
    excludedProjectIds: { type: [Schema.Types.ObjectId], default: [] },
    createdBy: { type: String, required: true },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true },
);

AwardSchema.index({ ownerType: 1, ownerId: 1, order: 1 });

export const AwardModel: Model<IAward> = mongoose.model<IAward>("Award", AwardSchema);
