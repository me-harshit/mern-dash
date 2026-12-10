import mongoose from 'mongoose';

/** Speech hand-out fields (services/speechPool.js), on text prompts (models/Speech.js) and image prompts (models/Collection.js). */
const { ObjectId } = mongoose.Schema.Types;

/** The hand-out fields, shared by text prompts (here) and image prompts (Collection.js fileFields). */
export function handoutFields() {
  return {
    assignedTo: ObjectId,
    assignedAt: Date,
    poolState: String, // unset | 'pool' | 'todo' | 'review' | 'rejected' | 'accepted' | 'closed'
    rejections: Number, // times the current holder's recording was rejected
    excludedUsers: [ObjectId],
    fromFolderId: ObjectId, // legacy batch a released prompt came from
    events: [{ _id: false, userId: ObjectId, event: String, reason: String, note: String, by: ObjectId, at: Date }],
  };
}

/** Indexes the hand-out needs on a prompt collection (`extra` = { prompt: true } for images). */
export function handoutIndexes(schema, extra = {}) {
  const pf = { projectId: { $exists: true }, ...extra };
  schema.index({ projectId: 1, folderId: 1, assignedTo: 1, order: 1 }, { partialFilterExpression: pf }); // next in the pool
  schema.index({ projectId: 1, assignedTo: 1, poolState: 1 }, { partialFilterExpression: pf }); // a participant's prompts
  schema.index({ projectId: 1, poolState: 1 }, { partialFilterExpression: pf }); // counts per state
}
