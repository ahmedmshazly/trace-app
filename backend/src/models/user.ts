import { Schema, model, type Types, type HydratedDocument } from 'mongoose';

/** Persisted shape of a User (an account holder who owns a private corpus). */
export interface User {
  email: string;
  /** bcrypt salted hash. Never plaintext, never serialized (Constitution V). */
  passwordHash: string;
  /**
   * Bumped on password reset (and similar revoke events). Embedded in JWTs as
   * `sev` so prior sessions can be invalidated without a denylist (R-003).
   */
  sessionEpoch: number;
  memoryWriteEpoch: number;
  memoryIndexEpoch: number;
  memory: {
    enabled: boolean;
    provider: 'browser' | 'render';
    embeddings: boolean;
    resurfacing: boolean;
    timezone: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface UserMethods {
  _id: Types.ObjectId;
}

export type UserDocument = HydratedDocument<User>;

const userSchema = new Schema<User>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    // `select: false` keeps the hash out of query results unless explicitly requested.
    passwordHash: { type: String, required: true, select: false },
    sessionEpoch: { type: Number, required: true, default: 0 },
    memoryWriteEpoch: { type: Number, default: 0 },
    memoryIndexEpoch: { type: Number, default: 0 },
    memory: {
      type: new Schema(
        {
          enabled: { type: Boolean, default: false },
          provider: { type: String, enum: ['browser', 'render'], default: 'browser' },
          embeddings: { type: Boolean, default: false },
          resurfacing: { type: Boolean, default: true },
          timezone: { type: String, default: 'UTC' },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    toJSON: {
      versionKey: false,
      transform(_doc, ret: Record<string, unknown>) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.passwordHash;
        delete ret.sessionEpoch;
        return ret;
      },
    },
  },
);

export const UserModel = model<User>('User', userSchema);
