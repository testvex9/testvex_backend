import mongoose from 'mongoose';

const adSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Title is required'],
    trim: true,
  },
  description: {
    type: String,
    default: '',
    trim: true,
  },
  mediaType: {
    type: String,
    enum: ['image', 'video'],
    required: true,
  },
  originalName: { type: String, required: true },
  mimeType:     { type: String, default: '' },
  size:         { type: String, default: '' },
  filePath:     { type: String, required: true },
  isActive:     { type: Boolean, default: true },
  order:        { type: Number,  default: 0 },
  // How many minutes after dismissal before the ticker re-appears (0 = never re-show)
  displayMinutes: { type: Number, default: 30 },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
}, { timestamps: true });

export default mongoose.model('Ad', adSchema);
