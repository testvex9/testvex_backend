import mongoose from 'mongoose';

const sectionSchema = new mongoose.Schema({
  name:               { type: String, required: true },
  duration:           { type: Number, default: 60 },
  totalMarks:         { type: Number, default: 0 },
  questions:          [{ type: mongoose.Schema.Types.ObjectId, ref: 'Question' }],
  questionsToAttempt: { type: Number, default: 0 },
  maxAttempts:        { type: Number, default: 0 },
  isAccessible:       { type: Boolean, default: true },
  allowedCourses:     { type: [String], default: [] },
  allowedBranches:    { type: [String], default: [] },
  allowedColleges:    [{ type: mongoose.Schema.Types.ObjectId, ref: 'College' }],
});

const examSchema = new mongoose.Schema({
  title:          { type: String, required: [true, 'Please provide exam title'], trim: true },
  description:    { type: String, default: '' },
  totalQuestions: { type: Number, default: 0 },
  totalMarks:     { type: Number, default: 0 },
  duration:       { type: Number, default: 180 },
  sections:       [sectionSchema],
  isPublished:    { type: Boolean, default: false },
  // 'competitive' = counted in ranks, limited attempts | 'practice' = unlimited, not ranked
  mode:           { type: String, enum: ['competitive', 'practice'], default: 'competitive' },
  createdBy:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // If set, this exam belongs to a specific college and is only visible to that college's students
  collegeId:      { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
}, { timestamps: true });

export default mongoose.model('Exam', examSchema);
