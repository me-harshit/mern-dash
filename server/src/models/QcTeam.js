import mongoose from 'mongoose';

/**
 * QC team (new app, no legacy table): a named group of quality_assurance users. Projects list their teams in
 * `project.qcTeamIds`; uploads into a folder without a QC user are shared out among the members (services/qcAssign.js).
 */
const { ObjectId } = mongoose.Schema.Types;

const qcTeamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true }, // lower-case name: team names are unique, case ignored
    description: { type: String, default: '' },
    members: { type: [ObjectId], default: [] },
    createdBy: ObjectId,
    updatedBy: ObjectId,
  },
  { collection: 'qcTeams', timestamps: true }
);
qcTeamSchema.index({ nameKey: 1 }, { unique: true });
qcTeamSchema.index({ members: 1 });

export const QcTeam = mongoose.model('QcTeam', qcTeamSchema);
