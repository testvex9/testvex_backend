import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import auth, { roleCheck } from '../middleware/auth.js';
import Ad from '../models/Ad.js';

const router = express.Router();

// ── Resolve __dirname in ESM ──────────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// ── Multer disk storage — saves to backend/uploads/ads/ ──────────────────────
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'ads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename:    (_req, file,  cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const allowed = /^(image|video)\//;
  allowed.test(file.mimetype)
    ? cb(null, true)
    : cb(new Error('Only image and video files are allowed'), false);
};

// 200 MB hard limit — handles even large videos
const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 200 * 1024 * 1024 },
});

// ── GET all ads (no file data, just metadata) ─────────────────────────────────
router.get('/', auth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.active === 'true') filter.isActive = true;
    if (req.query.type)             filter.mediaType  = req.query.type;

    const ads = await Ad.find(filter)
      .sort({ order: 1, createdAt: -1 })
      .select('-filePath');          // never leak server path to client
    res.json({ success: true, data: ads });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── GET single ad metadata ────────────────────────────────────────────────────
router.get('/:id', auth, async (req, res) => {
  try {
    const ad = await Ad.findById(req.params.id).select('-filePath');
    if (!ad) return res.status(404).json({ success: false, message: 'Ad not found' });
    res.json({ success: true, data: ad });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── STREAM media file ─────────────────────────────────────────────────────────
// Frontend calls: GET /api/ads/:id/media
// Works for both images and videos (supports Range requests for video seek)
router.get('/:id/media', auth, async (req, res) => {
  try {
    const ad = await Ad.findById(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: 'Ad not found' });

    const filePath = path.join(UPLOAD_DIR, path.basename(ad.filePath));
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'File not found on server' });
    }

    const stat     = fs.statSync(filePath);
    const fileSize = stat.size;
    const mimeType = ad.mimeType || 'application/octet-stream';

    // Range support — required for HTML5 <video> seek / progress bar
    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const parts  = rangeHeader.replace(/bytes=/, '').split('-');
      const start  = parseInt(parts[0], 10);
      const end    = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = (end - start) + 1;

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
      });
      fs.createReadStream(filePath).pipe(res);
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── CREATE ad — multipart/form-data upload (admin only) ──────────────────────
router.post('/', auth, roleCheck('admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const { title, description, order } = req.body;
    if (!title?.trim()) {
      fs.unlinkSync(req.file.path); // clean up orphaned file
      return res.status(400).json({ success: false, message: 'Title is required' });
    }

    const mediaType = req.file.mimetype.startsWith('image/') ? 'image' : 'video';
    const sizeMB    = (req.file.size / 1024 / 1024).toFixed(2) + ' MB';

    const ad = await Ad.create({
      title:          title.trim(),
      description:    description?.trim() || '',
      mediaType,
      originalName:   req.file.originalname,
      mimeType:       req.file.mimetype,
      size:           sizeMB,
      filePath:       req.file.filename,
      order:          order ? parseInt(order, 10) : 0,
      displayMinutes: req.body.displayMinutes ? parseInt(req.body.displayMinutes, 10) : 30,
      uploadedBy:     req.user.id,
    });

    const { filePath: _fp, ...adObj } = ad.toObject();
    res.status(201).json({ success: true, message: 'Ad created', data: adObj });
  } catch (err) {
    // Clean up uploaded file if DB write fails
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── UPDATE ad (admin only) ────────────────────────────────────────────────────
router.put('/:id', auth, roleCheck('admin'), async (req, res) => {
  try {
    const { title, description, isActive, order, displayMinutes } = req.body;
    const ad = await Ad.findByIdAndUpdate(
      req.params.id,
      { title, description, isActive, order, ...(displayMinutes !== undefined && { displayMinutes: parseInt(displayMinutes, 10) }) },
      { new: true, runValidators: true }
    ).select('-filePath');
    if (!ad) return res.status(404).json({ success: false, message: 'Ad not found' });
    res.json({ success: true, message: 'Ad updated', data: ad });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── DELETE ad — also removes file from disk (admin only) ─────────────────────
router.delete('/:id', auth, roleCheck('admin'), async (req, res) => {
  try {
    const ad = await Ad.findByIdAndDelete(req.params.id);
    if (!ad) return res.status(404).json({ success: false, message: 'Ad not found' });

    // Remove physical file
    const filePath = path.join(UPLOAD_DIR, path.basename(ad.filePath));
    if (fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch (_) { /* non-fatal */ }
    }

    res.json({ success: true, message: 'Ad deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
