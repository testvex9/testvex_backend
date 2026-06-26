import mongoose from 'mongoose';

const mediaGallerySchema = new mongoose.Schema({
  title:        { type: String, required: [true, 'Title is required'], trim: true },
  description:  { type: String, default: '', trim: true },
  mediaType:    { type: String, enum: ['image', 'video'], required: true },
  originalName: { type: String, required: true },
  mimeType:     { type: String, default: '' },
  size:         { type: String, default: '' },
  filePath:     { type: String, required: true },
  categoryId:   { type: mongoose.Schema.Types.ObjectId, ref: 'MediaCategory', required: true },
  isActive:     { type: Boolean, default: true },
  order:        { type: Number,  default: 0 },
  // Which college uploaded this (null = admin uploaded, visible to all)
  uploadedByCollege: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  uploadedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.model('MediaGallery', mediaGallerySchema);
