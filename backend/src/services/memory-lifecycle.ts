import mongoose, { type ClientSession } from 'mongoose';
import { UserModel } from '../models/user';
import { ConceptModel, CorrectionModel, FollowUpModel } from '../models/memory';
import { NotFoundError } from '../lib/errors';

/** Serialize cross-collection memory mutations with account deletion. Atlas and
 * local development both use replica sets; no model runs on the capture path. */
export async function memoryTransaction<T>(
  userId: string,
  work: (session: ClientSession) => Promise<T>,
  indexChange = true,
): Promise<T> {
  return mongoose.connection.transaction(async (session) => {
    const owner = await UserModel.findOneAndUpdate(
      { _id: userId },
      { $inc: { memoryWriteEpoch: 1, ...(indexChange ? { memoryIndexEpoch: 1 } : {}) } },
      { session },
    );
    if (!owner) throw new NotFoundError();
    return work(session);
  });
}
export async function purgeMemory(userId: string, session: ClientSession): Promise<void> {
  await ConceptModel.deleteMany({ userId }, { session });
  await CorrectionModel.deleteMany({ userId }, { session });
  await FollowUpModel.deleteMany({ userId }, { session });
}
