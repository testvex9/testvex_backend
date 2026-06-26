import mongoose from 'mongoose';

const materialSchema = new mongoose.Schema({
  title:        { type: String, required: [true, 'Title is required'], trim: true },
  originalName: { type: String, required: true },
  type:         { type: String, enum: ['pdf', 'ppt'], required: true },
  size:         { type: String, default: '' },
  category:     { type: String, trim: true, default: '' },
  // Access control
  accessColleges: [{ type: mongoose.Schema.Types.ObjectId, ref: 'College' }],
  accessCourses:  [{ type: String, trim: true }],
  accessBranches: [{ type: String, trim: true }],
  // Which college uploaded this (null = admin uploaded)
  uploadedByCollege: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  fileData:     { type: String, required: true },
  uploadedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.model('Material', materialSchema);
