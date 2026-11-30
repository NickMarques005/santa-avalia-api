// Consultas usadas por asset.service (extraídas do service: só acesso a dados, sem regra).
import { AssetModel } from "../models/asset.model";
import type { Types } from "mongoose";

export const deleteAssetsForDeleteFiles = (deleted: string[]) =>
    AssetModel.deleteMany({ public_id: { $in: deleted } }).exec();

export const updateAssetForIncrementAssetReference = (publicId: string, context: string) =>
    AssetModel.findOneAndUpdate(
            { public_id: publicId },
            {
                $inc: { reference_count: 1 },
                $set: { status: "active", pending_deletion_at: null },
                $setOnInsert: { public_id: publicId, scope: context === "report-logo" ? "report" : "form", context },
            },
            { upsert: true, new: true },
        );

export const updateAssetForDecrementAssetReference = (publicId: string) =>
    AssetModel.findOneAndUpdate(
            { public_id: publicId, reference_count: { $gt: 0 } },
            { $inc: { reference_count: -1 } },
            { new: true },
        );

export const updateAssetForDecrementAssetReference2 = (updatedId: Types.ObjectId) =>
    AssetModel.updateOne(
                { _id: updatedId, reference_count: 0, status: "active" },
                { $set: { status: "pending_deletion", pending_deletion_at: new Date() } },
            );
