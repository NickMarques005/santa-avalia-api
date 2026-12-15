import { Types } from "mongoose";
import { AwardModel } from "../models/award.model";
import type { AwardOwnerType, IAward } from "../models/award.model.types";

const oid = (id: string) => new Types.ObjectId(id);

export type AwardRow = IAward & { _id: Types.ObjectId };
export interface AwardOwner {
  type: AwardOwnerType;
  id: string;
}

const ownerFilter = (owner: AwardOwner) => ({ ownerType: owner.type, ownerId: oid(owner.id) });

export const AwardRepository = {
  listByOwner: (owner: AwardOwner) =>
    AwardModel.find(ownerFilter(owner)).sort({ order: 1, createdAt: 1 }).lean<AwardRow[]>().exec(),

  /** Vários donos de uma vez (vitrine pública). */
  listByOwners: (type: AwardOwnerType, ownerIds: string[]) =>
    ownerIds.length
      ? AwardModel.find({ ownerType: type, ownerId: { $in: ownerIds.map(oid) } })
          .sort({ order: 1, createdAt: 1 })
          .lean<AwardRow[]>()
          .exec()
      : Promise.resolve([] as AwardRow[]),

  countByOwner: (owner: AwardOwner) => AwardModel.countDocuments(ownerFilter(owner)).exec(),

  findInOwner: (owner: AwardOwner, awardId: string) =>
    AwardModel.findOne({ _id: oid(awardId), ...ownerFilter(owner) }).lean<AwardRow>().exec(),

  create: (data: Omit<IAward, "createdAt" | "updatedAt">) => AwardModel.create(data),

  update: (owner: AwardOwner, awardId: string, data: Partial<IAward>) =>
    AwardModel.findOneAndUpdate({ _id: oid(awardId), ...ownerFilter(owner) }, { $set: data }, { new: true })
      .lean<AwardRow>()
      .exec(),

  delete: (owner: AwardOwner, awardId: string) =>
    AwardModel.deleteOne({ _id: oid(awardId), ...ownerFilter(owner) }).exec(),

  /** Grava a ordem na sequência dos ids recebidos (ids de outro dono são ignorados pelo filtro). */
  reorder: (owner: AwardOwner, ids: string[]) =>
    AwardModel.bulkWrite(
      ids.map((id, index) => ({
        updateOne: { filter: { _id: oid(id), ...ownerFilter(owner) }, update: { $set: { order: index } } },
      })),
    ),

  deleteByOwner: (owner: AwardOwner) => AwardModel.deleteMany(ownerFilter(owner)).exec(),
};
