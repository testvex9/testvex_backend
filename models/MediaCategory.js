import mongoose from 'mongoose';

const mediaCategorySchema = new mongoose.Schema({
  name:         { type: String, required: [true, 'Name is required'], trim: true },
  description:  { type: String, default: '', trim: true },
  isActive:     { type: Boolean, default: true },
  order:        { type: Number,  default: 0 },
  accessColleges: [{ type: mongoose.Schema.Types.ObjectId, ref: 'College' }],
  accessCourses:  [{ type: String, trim: true }],
  accessBranches: [{ type: String, trim: true }],
  // Which college uploaded this (null = admin)
  uploadedByCollege: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  uploadedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.model('MediaCategory', mediaCategorySchema);
