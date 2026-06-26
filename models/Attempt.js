import mongoose from 'mongoose';

const answerSchema = new mongoose.Schema({
  questionId: mongoose.Schema.Types.ObjectId,
  selectedAnswer: mongoose.Schema.Types.Mixed,
  isCorrect: Boolean,
  marksObtained: Number,
  timeTaken: Number
}, { _id: false });

const sectionAttemptSchema = new mongoose.Schema({
  sectionId: String,
  answers: [answerSchema],
  marksObtained: Number,
  timeTaken: Number
}, { _id: false });

const attemptSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  examId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Exam',
    required: true
  },
  status: {
    type: String,
    enum: ['in-progress', 'completed', 'abandoned'],
    default: 'in-progress'
  },
  startTime: Date,
  endTime: Date,
  totalTime: Number,
  sectionAttempts: [sectionAttemptSchema],
  totalMarks: Number,
  obtainedMarks: Number,
  percentage: Number,
  rank: Number,
  questionsAttempted: Number,
  totalDisplayedQuestions: Number,  // how many questions were shown (questionsToAttempt or total)
  totalDisplayedMarks: Number,      // max marks for the displayed questions only
  correctAnswers: Number,
  wrongAnswers: Number,
  skippedQuestions: Number,
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

export default mongoose.model('Attempt', attemptSchema);
