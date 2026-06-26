import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import auth, { roleCheck } from '../middleware/auth.js';
import Magazine from '../models/Magazine.js';
import User from '../models/User.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'magazines');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename:    (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});
const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    file.mimetype === 'application/pdf' ? cb(null, true) : cb(new Error('Only PDF files are allowed'), false);
  },
  limits: { fileSize: 100 * 1024 * 1024 },
});

// GET all magazines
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
        // Admin-uploaded, scoped to college
        { uploadedByCollege: null, accessColleges: user?.collegeId },
        // Admin-uploaded, scoped to course
        { uploadedByCollege: null, accessCourses: user?.course },
        // Admin-uploaded, scoped to branch
        { uploadedByCollege: null, accessBranches: user?.branch },
      ];
    } else if (req.user.role === 'college') {
      filter.uploadedByCollege = req.user.collegeId;
    }

    const magazines = await Magazine.find(filter).sort({ order: 1, createdAt: -1 }).select('-filePath');
    res.json({ success: true, data: magazines });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// STREAM PDF
router.get('/:id/file', auth, async (req, res) => {
  try {
    const mag = await Magazine.findById(req.params.id);
    if (!mag) return res.status(404).json({ success: false, message: 'Magazine not found' });

    if (req.user.role === 'student') {
      const user = await User.findById(req.user.id).lean();
      if (mag.uploadedByCollege) {
        // College-uploaded: student must be from same college
        if (mag.uploadedByCollege.toString() !== user?.collegeId?.toString()) {
          return res.status(403).json({ success: false, message: 'Access denied' });
        }
      } else {
        // Admin-uploaded: check access arrays
        const hasCollege = !mag.accessColleges?.length || mag.accessColleges.some(c => c.toString() === user?.collegeId?.toString());
        const hasCourse  = !mag.accessCourses?.length  || mag.accessCourses.includes(user?.course);
        const hasBranch  = !mag.accessBranches?.length || mag.accessBranches.includes(user?.branch);
        if (!(hasCollege && hasCourse && hasBranch)) return res.status(403).json({ success: false, message: 'Access denied' });
      }
    } else if (req.user.role === 'college') {
      if (mag.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const filePath = path.join(UPLOAD_DIR, path.basename(mag.filePath));
    if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, message: 'File not found on server' });
    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end   = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${fileSize}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Content-Type': 'application/pdf' });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.status(200).set({ 'Content-Length': fileSize, 'Content-Type': 'application/pdf', 'Accept-Ranges': 'bytes', 'Content-Disposition': `inline; filename="${mag.originalName}"` });
      fs.createReadStream(filePath).pipe(res);
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// CREATE — admin or college
router.post('/', auth, roleCheck('admin', 'college'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'No PDF uploaded' });
    const { title, description, edition, order, category, accessColleges, accessCourses, accessBranches } = req.body;
    if (!title?.trim()) { fs.unlinkSync(req.file.path); return res.status(400).json({ success: false, message: 'Title is required' }); }

    const magData = {
      title: title.trim(), description: description?.trim() || '', edition: edition?.trim() || '',
      category: category?.trim() || '', originalName: req.file.originalname,
      size: (req.file.size / 1024 / 1024).toFixed(2) + ' MB', filePath: req.file.filename,
      order: order ? parseInt(order, 10) : 0,
      uploadedBy: req.user.id,
    };

    if (req.user.role === 'college') {
      magData.uploadedByCollege = req.user.collegeId;
      magData.accessColleges = [req.user.collegeId];
      magData.accessCourses  = accessCourses  ? JSON.parse(accessCourses)  : [];
      magData.accessBranches = accessBranches ? JSON.parse(accessBranches) : [];
    } else {
      magData.accessColleges = accessColleges ? JSON.parse(accessColleges) : [];
      magData.accessCourses  = accessCourses  ? JSON.parse(accessCourses)  : [];
      magData.accessBranches = accessBranches ? JSON.parse(accessBranches) : [];
    }

    const mag = await Magazine.create(magData);
    const { filePath: _fp, ...obj } = mag.toObject();
    res.status(201).json({ success: true, message: 'Magazine uploaded', data: obj });
  } catch (err) {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: err.message });
  }
});

// UPDATE — admin or college (college only their own)
router.put('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const mag = await Magazine.findById(req.params.id);
    if (!mag) return res.status(404).json({ success: false, message: 'Magazine not found' });
    if (req.user.role === 'college' && mag.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const { title, description, edition, isActive, order, category, accessColleges, accessCourses, accessBranches } = req.body;
    const updateData = { title, description, edition, isActive, order, category, accessCourses: accessCourses || [], accessBranches: accessBranches || [] };
    if (req.user.role === 'admin') updateData.accessColleges = accessColleges || [];
    const updated = await Magazine.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true }).select('-filePath');
    res.json({ success: true, message: 'Updated', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE — admin or college (college only their own)
router.delete('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const mag = await Magazine.findById(req.params.id);
    if (!mag) return res.status(404).json({ success: false, message: 'Magazine not found' });
    if (req.user.role === 'college' && mag.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    await Magazine.findByIdAndDelete(req.params.id);
    const fp = path.join(UPLOAD_DIR, path.basename(mag.filePath));
    if (fs.existsSync(fp)) { try { fs.unlinkSync(fp); } catch (_) {} }
    res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
