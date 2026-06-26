import mongoose from 'mongoose';

const magazineSchema = new mongoose.Schema({
  title:        { type: String, required: [true, 'Title is required'], trim: true },
  description:  { type: String, default: '', trim: true },
  edition:      { type: String, default: '', trim: true },
  category:     { type: String, default: '', trim: true },
  originalName: { type: String, required: true },
  size:         { type: String, default: '' },
  filePath:     { type: String, required: true },
  isActive:     { type: Boolean, default: true },
  order:        { type: Number,  default: 0 },
  // Access control
  accessColleges: [{ type: mongoose.Schema.Types.ObjectId, ref: 'College' }],
  accessCourses:  [{ type: String, trim: true }],
  accessBranches: [{ type: String, trim: true }],
  // Which college uploaded this (null = admin uploaded)
  uploadedByCollege: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  uploadedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.model('Magazine', magazineSchema);
