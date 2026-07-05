import { UserModel } from "@domains/users/models/user.model";
import { escapeRegex } from "@domains/users/helpers/format.helpers";
import { FindBinUsersOpts } from "@domains/admin/types/adminUserManagement.local.types";
import generateResourceId from "@utils/helpers/generate/generateResourceId.helper";

// $ne: true cobre isAnonymized: false, null e campo ausente
const NOT_ANONYMIZED = { isAnonymized: { $ne: true } };

const buildBinQuery = (search?: string) => {
  const query: Record<string, any> = {
    isDeleted: true,
    ...NOT_ANONYMIZED,
  };

  if (search && search.trim().length > 0) {
    const escaped = escapeRegex(search.trim());
    const regex = new RegExp(escaped, "i");
    query.$or = [{ username: regex }, { name: regex }, { email: regex }];
  }

  return query;
};

export const findBinUsers = async ({
  search,
  skip = 0,
  limit = 10,
}: FindBinUsersOpts) =>
  UserModel.find(buildBinQuery(search))
    .sort({ deletedAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

export const countBinUsers = async ({
  search,
}: Pick<FindBinUsersOpts, "search">): Promise<number> =>
  UserModel.countDocuments(buildBinQuery(search)).exec();

export const findBinUserById = async (id: string) =>
  UserModel.findOne({ _id: id, isDeleted: true, ...NOT_ANONYMIZED }).lean();

export const restoreBinUserById = async (id: string) =>
  UserModel.findOneAndUpdate(
    { _id: id, isDeleted: true, ...NOT_ANONYMIZED },
    {
      $set: {
        isDeleted: false,
        status: "active",
        deletedAt: null,
        deletedBy: null,
      },
    },
    { new: true },
  ).lean();

export const restoreAllBinUsers = async () =>
  UserModel.updateMany(
    { isDeleted: true, ...NOT_ANONYMIZED },
    {
      $set: {
        isDeleted: false,
        status: "active",
        deletedAt: null,
        deletedBy: null,
      },
    },
  );

export const anonymizeBinUserById = async (id: string) =>
  UserModel.findOneAndUpdate(
    { _id: id, isDeleted: true, ...NOT_ANONYMIZED },
    {
      $set: {
        name: "[removido]",
        email: `${generateResourceId("deleted")}@removed.local`,
        username: generateResourceId("deleted"),
        avatar: "",
        isEmailVerified:  false,
        avatarId: null,
        uid: `deleted_${id}`,
        isAnonymized: true,
        anonymizedAt: new Date(),
      },
    },
    { new: true },
  ).lean();

export const findAllBinUsersForDeletion = async () =>
  UserModel.find({ isDeleted: true, ...NOT_ANONYMIZED })
    .select("_id uid name email")
    .lean();

export const findBinUsersByIds = async (ids: string[]) =>
  UserModel.find({ _id: { $in: ids }, isDeleted: true, ...NOT_ANONYMIZED })
    .select("_id uid name email")
    .lean();

export const restoreBinUsersByIds = async (ids: string[]) =>
  UserModel.updateMany(
    { _id: { $in: ids }, isDeleted: true, ...NOT_ANONYMIZED },
    {
      $set: {
        isDeleted: false,
        status: "active",
        deletedAt: null,
        deletedBy: null,
      },
    },
  );

export const anonymizeBinUsersByIds = async (ids: string[]) => {
  const bulkOps = ids.map((id) => ({
    updateOne: {
      filter: { _id: id, isDeleted: true, ...NOT_ANONYMIZED },
      update: {
        $set: {
          name: "[removido]",
          email: `${generateResourceId("deleted")}@removed.local`,
          username: generateResourceId("deleted"),
          avatar: "",
          avatarId: null,
          uid: `deleted_${id}`,
          isAnonymized: true,
          anonymizedAt: new Date(),
        },
      },
    },
  }));
  return UserModel.bulkWrite(bulkOps);
};

export const anonymizeAllBinUsers = async () =>
  UserModel.find({ isDeleted: true, ...NOT_ANONYMIZED })
    .select("_id uid")
    .lean()
    .then(async (users) => {
      const bulkOps = users.map((u) => ({
        updateOne: {
          filter: { _id: u._id },
          update: {
            $set: {
              name: "[removido]",
              email: `${generateResourceId("deleted")}@removed.local`,
              username: generateResourceId("deleted"),
              avatar: "",
              avatarId: null,
              uid: `deleted_${u._id}`,
              isAnonymized: true,
              anonymizedAt: new Date(),
            },
          },
        },
      }));
      return UserModel.bulkWrite(bulkOps);
    });