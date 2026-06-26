import mongoose from 'mongoose';

const questionSchema = new mongoose.Schema({
  examId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Exam',
    required: true
  },
  sectionId: String,
  text: {
    type: String,
    required: false,
    default: '',
  },
  type: {
    type: String,
    enum: ['mcq', 'msq', 'essay'],
    required: true
  },
  options: [{
    id: String,
    text: String
  }],
  correctAnswer: mongoose.Schema.Types.Mixed,
  marks: {
    type: Number,
    default: 1
  },
  negativeMarks: {
    type: Number,
    default: 0
  },
  explanation: String,
  wordLimit: {
    type: Number,
    default: null,
  },
  imageUrl: String,
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

export default mongoose.model('Question', questionSchema);
