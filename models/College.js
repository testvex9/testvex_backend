import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const collegeSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'College name is required'],
    trim: true,
    unique: true
  },
  regNo: {
    type: String,
    trim: true,
    default: null
  },
  password: {
    type: String,
    default: null,
    select: false   // never returned in queries unless explicitly requested
  },
  // plainPassword stores the admin-set password in plaintext so admin can view it.
  // Only accessible via the admin credentials endpoint — never sent in normal list queries.
  plainPassword: {
    type: String,
    default: null,
    select: false
  },
  phone: {
    type: String,
    trim: true,
    default: null
  },
  address: {
    type: String,
    trim: true,
    default: null
  },
  city: {
    type: String,
    trim: true,
    default: null
  },
  state: {
    type: String,
    trim: true,
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  isAccessGranted: {
    type: Boolean,
    default: false,
  }
}, { timestamps: true });

// Hash the college password before saving (mirrors User model)
collegeSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

collegeSchema.methods.matchPassword = async function (entered) {
  if (!this.password) return false;
  return bcrypt.compare(entered, this.password);
};

export default mongoose.model('College', collegeSchema);
