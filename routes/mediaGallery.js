import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import auth, { roleCheck } from '../middleware/auth.js';
import MediaGallery from '../models/MediaGallery.js';
import MediaCategory from '../models/MediaCategory.js';
import User from '../models/User.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'media-gallery');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename:    (_req, file,  cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});
const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    /^image\//.test(file.mimetype)
      ? cb(null, true)
      : cb(new Error('Only image files are allowed'), false);
  },
  limits: { fileSize: 50 * 1024 * 1024 },
});

// GET items
// - admin: all
// - college: only their own
// - student: college-uploaded (only their college) + admin-uploaded (no college)
router.get('/', auth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.active === 'true') filter.isActive   = true;
    if (req.query.type)              filter.mediaType   = req.query.type;
    if (req.query.categoryId)        filter.categoryId  = req.query.categoryId;

    if (req.user.role === 'student') {
      const user = await User.findById(req.user.id).lean();
      filter.$or = [
        // College-uploaded — only this student's college
        { uploadedByCollege: user?.collegeId },
        // Admin-uploaded (no college scope)
        { uploadedByCollege: null },
      ];
    } else if (req.user.role === 'college') {
      filter.uploadedByCollege = req.user.collegeId;
    }

    const items = await MediaGallery.find(filter)
      .sort({ order: 1, createdAt: 1 })
      .select('-filePath')
      .populate('categoryId', 'name');
    res.json({ success: true, data: items });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET single item metadata
router.get('/:id', auth, async (req, res) => {
  try {
    const item = await MediaGallery.findById(req.params.id).select('-filePath');
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });
    if (req.user.role === 'student' && item.uploadedByCollege) {
      const user = await User.findById(req.user.id).lean();
      if (item.uploadedByCollege.toString() !== user?.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }
    if (req.user.role === 'college' && item.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    res.json({ success: true, data: item });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// STREAM media file — with college isolation for students
router.get('/:id/media', auth, async (req, res) => {
  try {
    const item = await MediaGallery.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });

    // Student: if college-uploaded, must be from same college
    if (req.user.role === 'student' && item.uploadedByCollege) {
      const user = await User.findById(req.user.id).lean();
      if (item.uploadedByCollege.toString() !== user?.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const filePath = path.join(UPLOAD_DIR, path.basename(item.filePath));
    if (!fs.existsSync(filePath))
      return res.status(404).json({ success: false, message: 'File not found on server' });

    const stat     = fs.statSync(filePath);
    const fileSize = stat.size;
    const mimeType = item.mimeType || 'image/jpeg';
    const rangeHeader = req.headers.range;

    // Use res.set() instead of res.writeHead() so CORS headers from middleware are preserved.
    // res.writeHead() replaces ALL headers, stripping the Access-Control-Allow-Origin header
    // set by the cors middleware — causing fetch() to fail with a CORS error.
    if (rangeHeader) {
      const parts     = rangeHeader.replace(/bytes=/, '').split('-');
      const start     = parseInt(parts[0], 10);
      const end       = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;
      res.status(206).set({
        'Content-Range':  `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges':  'bytes',
        'Content-Length': chunkSize,
        'Content-Type':   mimeType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.status(200).set({
        'Content-Length': fileSize,
        'Content-Type':   mimeType,
        'Accept-Ranges':  'bytes',
        'Cache-Control':  'private, max-age=3600',
      });
      fs.createReadStream(filePath).pipe(res);
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// BULK CREATE — admin or college
router.post('/bulk', auth, roleCheck('admin', 'college'), upload.array('files', 50), async (req, res) => {
  const uploadedFiles = req.files || [];
  const saved = [];
  const failed = [];
  try {
    const { categoryId, description } = req.body;
    if (!categoryId) {
      for (const f of uploadedFiles) fs.unlinkSync(f.path);
      return res.status(400).json({ success: false, message: 'categoryId is required' });
    }
    const cat = await MediaCategory.findById(categoryId);
    if (!cat) {
      for (const f of uploadedFiles) fs.unlinkSync(f.path);
      return res.status(404).json({ success: false, message: 'Category not found' });
    }
    // College: verify category belongs to them
    if (req.user.role === 'college' && cat.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      for (const f of uploadedFiles) fs.unlinkSync(f.path);
      return res.status(403).json({ success: false, message: 'Category does not belong to your college' });
    }
    const existingCount = await MediaGallery.countDocuments({ categoryId });
    for (let i = 0; i < uploadedFiles.length; i++) {
      const f = uploadedFiles[i];
      try {
        const mediaType = 'image'; // only images allowed
        const autoTitle = f.originalname.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        const itemData = {
          title:        autoTitle.charAt(0).toUpperCase() + autoTitle.slice(1),
          description:  description?.trim() || '',
          mediaType,
          originalName: f.originalname,
          mimeType:     f.mimetype,
          size:         (f.size / 1024 / 1024).toFixed(2) + ' MB',
          filePath:     f.filename,
          categoryId,
          order:        existingCount + i,
          uploadedBy:   req.user.id,
        };
        if (req.user.role === 'college') itemData.uploadedByCollege = req.user.collegeId;
        const item = await MediaGallery.create(itemData);
        const { filePath: _fp, ...obj } = item.toObject();
        saved.push(obj);
      } catch (err) {
        failed.push({ name: f.originalname, error: err.message });
        try { fs.unlinkSync(f.path); } catch (_) {}
      }
    }
    res.status(201).json({ success: true, message: `${saved.length} file(s) uploaded${failed.length ? `, ${failed.length} failed` : ''}`, data: saved, failed });
  } catch (err) {
    for (const f of uploadedFiles) { try { fs.unlinkSync(f.path); } catch (_) {} }
    res.status(500).json({ success: false, message: err.message });
  }
});

// UPDATE item — admin or college (own items only)
router.put('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const item = await MediaGallery.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });
    if (req.user.role === 'college' && item.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const { title, description, isActive, order } = req.body;
    const updated = await MediaGallery.findByIdAndUpdate(req.params.id, { title, description, isActive, order }, { new: true, runValidators: true }).select('-filePath');
    res.json({ success: true, message: 'Updated', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE item — admin or college (own items only)
router.delete('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const item = await MediaGallery.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });
    if (req.user.role === 'college' && item.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    await MediaGallery.findByIdAndDelete(req.params.id);
    const fp = path.join(UPLOAD_DIR, path.basename(item.filePath));
    if (fs.existsSync(fp)) { try { fs.unlinkSync(fp); } catch (_) {} }
    res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
