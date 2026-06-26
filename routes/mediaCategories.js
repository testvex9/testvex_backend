import express from 'express';
import auth, { roleCheck } from '../middleware/auth.js';
import MediaCategory from '../models/MediaCategory.js';
import MediaGallery  from '../models/MediaGallery.js';
import User from '../models/User.js';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'media-gallery');

// GET all categories
// - admin: all
// - college: only their own
// - student: college-uploaded (only their college) + admin-uploaded (access control)
router.get('/', auth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.active === 'true') filter.isActive = true;

    if (req.user.role === 'student') {
      const user = await User.findById(req.user.id).lean();
      filter.$or = [
        // College-uploaded — only this student's college
        { uploadedByCollege: user?.collegeId },
        // Admin-uploaded, open access
        {
          uploadedByCollege: null,
          accessColleges: { $size: 0 },
          accessCourses:  { $size: 0 },
          accessBranches: { $size: 0 },
        },
        // Admin-uploaded, scoped
        { uploadedByCollege: null, accessColleges: user?.collegeId },
        { uploadedByCollege: null, accessCourses: user?.course },
        { uploadedByCollege: null, accessBranches: user?.branch },
      ];
    } else if (req.user.role === 'college') {
      filter.uploadedByCollege = req.user.collegeId;
    }

    const cats = await MediaCategory.find(filter).sort({ order: 1, createdAt: -1 });
    const withCounts = await Promise.all(cats.map(async (cat) => {
      const mediaFilter = { categoryId: cat._id };
      // Count only items belonging to same scope as the category
      if (cat.uploadedByCollege) mediaFilter.uploadedByCollege = cat.uploadedByCollege;
      const total  = await MediaGallery.countDocuments(mediaFilter);
      const images = await MediaGallery.countDocuments({ ...mediaFilter, mediaType: 'image' });
      const videos = await MediaGallery.countDocuments({ ...mediaFilter, mediaType: 'video' });
      const cover  = await MediaGallery.findOne({ ...mediaFilter, mediaType: 'image', isActive: true }).select('_id').lean();
      return { ...cat.toObject(), totalItems: total, imageCount: images, videoCount: videos, coverId: cover?._id || null };
    }));

    res.json({ success: true, data: withCounts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET single category
router.get('/:id', auth, async (req, res) => {
  try {
    const cat = await MediaCategory.findById(req.params.id);
    if (!cat) return res.status(404).json({ success: false, message: 'Category not found' });
    res.json({ success: true, data: cat });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// CREATE — admin or college
router.post('/', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const { name, description, order, accessColleges, accessCourses, accessBranches } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Name is required' });
    const catData = {
      name: name.trim(),
      description: description?.trim() || '',
      order: order ? parseInt(order, 10) : 0,
      uploadedBy: req.user.id,
    };
    if (req.user.role === 'college') {
      catData.uploadedByCollege = req.user.collegeId;
      catData.accessColleges = [req.user.collegeId];
      catData.accessCourses  = accessCourses  || [];
      catData.accessBranches = accessBranches || [];
    } else {
      catData.accessColleges = accessColleges || [];
      catData.accessCourses  = accessCourses  || [];
      catData.accessBranches = accessBranches || [];
    }
    const cat = await MediaCategory.create(catData);
    res.status(201).json({ success: true, message: 'Category created', data: cat });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// UPDATE — admin or college (own only)
router.put('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const cat = await MediaCategory.findById(req.params.id);
    if (!cat) return res.status(404).json({ success: false, message: 'Category not found' });
    if (req.user.role === 'college' && cat.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const { name, description, isActive, order, accessColleges, accessCourses, accessBranches } = req.body;
    const updateData = { name, description, isActive, order, accessCourses, accessBranches };
    if (req.user.role === 'admin') updateData.accessColleges = accessColleges;
    const updated = await MediaCategory.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true });
    res.json({ success: true, message: 'Updated', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE — admin or college (own only)
router.delete('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const cat = await MediaCategory.findById(req.params.id);
    if (!cat) return res.status(404).json({ success: false, message: 'Category not found' });
    if (req.user.role === 'college' && cat.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const mediaItems = await MediaGallery.find({ categoryId: req.params.id });
    for (const item of mediaItems) {
      const fp = path.join(UPLOAD_DIR, path.basename(item.filePath));
      if (fs.existsSync(fp)) { try { fs.unlinkSync(fp); } catch (_) {} }
    }
    await MediaGallery.deleteMany({ categoryId: req.params.id });
    await MediaCategory.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Category and all its media deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
