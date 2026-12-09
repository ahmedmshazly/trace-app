import { Schema, model, type Types } from 'mongoose';

export interface Concept {
  userId: Types.ObjectId;
  key: string;
  kind: string;
  label: string;
  aliases: string[];
  unit: string | null;
  confirmed: boolean;
  hidden: boolean;
}
const conceptSchema = new Schema<Concept>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    kind: { type: String, required: true },
    label: { type: String, required: true },
    aliases: { type: [String], default: [] },
    unit: { type: String, default: null },
    confirmed: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false },
  },
  { timestamps: true },
);
conceptSchema.index({ userId: 1, key: 1 }, { unique: true });
export const ConceptModel = model<Concept>('MemoryConcept', conceptSchema);

export interface Correction {
  userId: Types.ObjectId;
  entryId: Types.ObjectId;
  key: string;
  evidence: string;
  status: 'confirmed' | 'dismissed';
  value?: string | number;
  conceptId?: string;
}
const correctionSchema = new Schema<Correction>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    entryId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    evidence: { type: String, required: true },
    status: { type: String, enum: ['confirmed', 'dismissed'], required: true },
    value: Schema.Types.Mixed,
    conceptId: String,
  },
  { timestamps: true },
);
correctionSchema.index({ userId: 1, entryId: 1, key: 1 }, { unique: true });
export const CorrectionModel = model<Correction>('MemoryCorrection', correctionSchema);

export interface FollowUp {
  userId: Types.ObjectId;
  entryId: Types.ObjectId;
  key: string;
  evidence: string;
  dueAt: Date;
  state: 'active' | 'snoozed' | 'dismissed' | 'completed';
  outcomeEntryId?: Types.ObjectId;
  outcomeRevision?: number;
}
const followUpSchema = new Schema<FollowUp>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    entryId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    evidence: { type: String, required: true },
    dueAt: { type: Date, required: true },
    state: {
      type: String,
      enum: ['active', 'snoozed', 'dismissed', 'completed'],
      default: 'active',
    },
    outcomeEntryId: Schema.Types.ObjectId,
    outcomeRevision: Number,
  },
  { timestamps: true },
);
followUpSchema.index({ userId: 1, entryId: 1, key: 1 }, { unique: true });
export const FollowUpModel = model<FollowUp>('MemoryFollowUp', followUpSchema);
