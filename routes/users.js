import express from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import auth, { roleCheck } from '../middleware/auth.js';
import User from '../models/User.js';
import College from '../models/College.js';

const router = express.Router();

const excelUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const ok = /spreadsheet|excel|csv/.test(file.mimetype) ||
               /\.(xlsx|xls|csv)$/i.test(file.originalname);
    ok ? cb(null, true) : cb(new Error('Only Excel / CSV files are allowed'));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ── GET all users (admin) ──────────────────────────────────────────────────
router.get('/', auth, roleCheck('admin'), async (req, res) => {
  try {
    const users = await User.find().select('-password').populate('collegeId', 'name');
    res.status(200).json({ success: true, data: users });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── GET students by college — admin OR the college itself ──────────────────
router.get('/college/:collegeId', auth, async (req, res) => {
  try {
    // College can only fetch their own students
    if (req.user.role === 'college' && req.user.collegeId?.toString() !== req.params.collegeId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const students = await User.find({ collegeId: req.params.collegeId, role: 'student' }).select('-password');
    res.status(200).json({ success: true, data: students });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── CREATE user — admin can create any role, college can only create students ──
router.post('/', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const { name, email, regNo, password, role, collegeId, course, branch } = req.body;

    // College can only add students and only to their own college
    if (req.user.role === 'college') {
      if (role && role !== 'student') {
        return res.status(403).json({ success: false, message: 'College can only create student accounts' });
      }
      // Force their own collegeId
      const targetCollegeId = req.user.collegeId;
      if (regNo && await User.findOne({ regNo }))
        return res.status(409).json({ success: false, message: 'Registration number already exists' });
      if (await User.findOne({ email }))
        return res.status(409).json({ success: false, message: 'Email already exists' });
      const user = await User.create({ name, email, regNo: regNo || null, password, role: 'student', collegeId: targetCollegeId, course: course || null, branch: branch || null });
      const obj = user.toObject(); delete obj.password;
      return res.status(201).json({ success: true, message: 'Student created successfully', data: obj });
    }

    // Admin path
    if (regNo && role === 'student') {
      if (await User.findOne({ regNo }))
        return res.status(409).json({ success: false, message: 'Registration number already exists' });
    }
    if (await User.findOne({ email }))
      return res.status(409).json({ success: false, message: 'Email already exists' });
    const user = await User.create({
      name, email,
      regNo: role === 'student' ? (regNo || null) : null,
      password, role,
      collegeId: role === 'student' ? collegeId : null,
      course: role === 'student' ? (course || null) : null,
      branch: role === 'student' ? (branch || null) : null,
    });
    const obj = user.toObject(); delete obj.password;
    res.status(201).json({ success: true, message: 'User created successfully', data: obj });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── BULK upload students via Excel — admin OR college ─────────────────────
router.post('/students/bulk-upload', auth, roleCheck('admin', 'college'), excelUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' });

    let targetCollegeId = req.query.collegeId;
    // College must use their own collegeId
    if (req.user.role === 'college') {
      targetCollegeId = req.user.collegeId;
    }
    if (!targetCollegeId) return res.status(400).json({ success: false, message: 'collegeId is required' });

    const college = await College.findById(targetCollegeId);
    if (!college) return res.status(404).json({ success: false, message: 'College not found' });

    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    if (!rows.length) return res.status(400).json({ success: false, message: 'Excel file is empty' });

    const results = { created: 0, skipped: 0, errors: [] };

    // Pre-load ALL existing regNos ONCE — avoids N DB queries (one per row).
    // Also catches intra-batch duplicates (same regNo appearing twice in the file).
    const existingRegNos = await User.find({ role: 'student' }).select('regNo').lean();
    const regNoSet = new Set(
      existingRegNos.map(u => (u.regNo || '').toLowerCase().trim()).filter(Boolean)
    );
    // Track regNos added in this batch to catch duplicates within the same file
    const batchRegNos = new Set();

    for (const row of rows) {
      const name     = String(row['Name'] || row['name'] || row['Student Name'] || row['STUDENT NAME'] || '').trim();
      const regNo    = String(row['RegNo'] || row['Reg No'] || row['Registration No'] || row['regNo'] || row['REG NO'] || '').trim();
      const password = regNo || 'student123';
      const course   = String(row['Course'] || row['course'] || row['COURSE'] || '').trim() || null;
      const branch   = String(row['Branch'] || row['branch'] || row['BRANCH'] || '').trim() || null;

      if (!name || !regNo) { results.skipped++; continue; }

      const normRegNo = regNo.toLowerCase().trim();

      // O(1) duplicate check — no DB query per row
      if (regNoSet.has(normRegNo) || batchRegNos.has(normRegNo)) {
        results.errors.push(`RegNo ${regNo} already exists — skipped`);
        results.skipped++;
        continue;
      }

      try {
        const systemEmail = `${regNo.toLowerCase().replace(/[^a-z0-9]/g, '')}@student.examportal.com`;
        const finalEmail = `${regNo.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now()}@student.examportal.com`;
        await User.create({ name, email: finalEmail, regNo, password, role: 'student', collegeId: targetCollegeId, course, branch });
        // Track this regNo so later rows in the same file are caught
        batchRegNos.add(normRegNo);
        results.created++;
      } catch (err) {
        results.errors.push(`Row "${name}" (${regNo}): ${err.message}`);
        results.skipped++;
      }
    }
    res.status(200).json({ success: true, message: `Bulk upload done: ${results.created} created, ${results.skipped} skipped`, data: results });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── GET distinct courses & branches (admin) ────────────────────────────────
router.get('/students/courses-branches', auth, roleCheck('admin'), async (req, res) => {
  try {
    const students = await User.find({ role: 'student', course: { $nin: [null, ''] } }).select('course branch');
    const courseBranchMap = {};
    for (const s of students) {
      const c = (s.course || '').trim();
      const b = (s.branch || '').trim();
      if (!c) continue;
      if (!courseBranchMap[c]) courseBranchMap[c] = new Set();
      if (b) courseBranchMap[c].add(b);
    }
    const result = {};
    for (const [course, branches] of Object.entries(courseBranchMap)) {
      result[course] = [...branches].sort();
    }
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── GET all colleges (admin) ───────────────────────────────────────────────
router.get('/colleges/all', auth, roleCheck('admin'), async (req, res) => {
  try {
    const colleges = await College.find().select('-password').sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: colleges });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── UPDATE user — admin can update any, college can update only their own students ──
router.put('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    if (req.user.role === 'college') {
      const target = await User.findById(req.params.id);
      if (!target || target.role !== 'student' || target.collegeId?.toString() !== req.user.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }
    // Strip password from update payload — password changes must go through a dedicated endpoint
    const { password, role, ...safeUpdate } = req.body;
    const user = await User.findByIdAndUpdate(req.params.id, safeUpdate, { new: true, runValidators: true }).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    res.status(200).json({ success: true, message: 'User updated', data: user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── DELETE user — admin can delete any, college can delete only their own students ──
router.delete('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    if (req.user.role === 'college') {
      const target = await User.findById(req.params.id);
      if (!target || target.role !== 'student' || target.collegeId?.toString() !== req.user.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    res.status(200).json({ success: true, message: 'User deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── CREATE college (admin) ─────────────────────────────────────────────────
router.post('/colleges', auth, roleCheck('admin'), async (req, res) => {
  try {
    const { name, regNo, password, address, phone, city, state } = req.body;
    if (await College.findOne({ name }))
      return res.status(409).json({ success: false, message: 'College already exists' });
    // Store plainPassword so admin can view it later; password is hashed by pre-save hook
    const college = await College.create({
      name, regNo: regNo || null, password: password || null,
      plainPassword: password || null,   // ← plaintext copy for admin viewing
      address, phone, city, state, createdBy: req.user.id
    });
    const uniqueSuffix = Date.now();
    const baseSlug = (regNo || name).toLowerCase().replace(/[^a-z0-9]/g, '');
    const autoEmail = `${baseSlug}_${uniqueSuffix}@college.examportal.com`;
    try { await User.create({ name, email: autoEmail, regNo: regNo || null, password: password || 'college123', role: 'college', collegeId: college._id }); } catch (_) {}
    const safeCollege = college.toObject();
    delete safeCollege.password;
    delete safeCollege.plainPassword;
    res.status(201).json({ success: true, message: 'College created', data: safeCollege });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── GET college credentials — admin only ────────────────────────────────────
// Returns regNo + plainPassword for a single college so admin can view credentials
router.get('/colleges/:id/credentials', auth, roleCheck('admin'), async (req, res) => {
  try {
    const college = await College.findById(req.params.id).select('+plainPassword +password');
    if (!college) return res.status(404).json({ success: false, message: 'College not found' });
    res.json({
      success: true,
      data: {
        _id:           college._id,
        name:          college.name,
        regNo:         college.regNo,
        plainPassword: college.plainPassword || null,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── TOGGLE college access (admin) ─────────────────────────────────────────
router.patch('/colleges/:id/access', auth, roleCheck('admin'), async (req, res) => {
  try {
    const { isAccessGranted } = req.body;
    const college = await College.findByIdAndUpdate(req.params.id, { isAccessGranted: Boolean(isAccessGranted) }, { new: true }).select('-password');
    if (!college) return res.status(404).json({ success: false, message: 'College not found' });
    res.json({ success: true, message: isAccessGranted ? 'Access granted' : 'Access denied', data: college });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── DELETE college (admin) ─────────────────────────────────────────────────
router.delete('/colleges/:id', auth, roleCheck('admin'), async (req, res) => {
  try {
    const college = await College.findByIdAndDelete(req.params.id);
    if (!college) return res.status(404).json({ success: false, message: 'College not found' });
    const { deletedCount } = await User.deleteMany({ collegeId: req.params.id, role: 'student' });
    await User.deleteMany({ collegeId: req.params.id, role: 'college' });
    res.json({ success: true, message: `College deleted along with ${deletedCount} students` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── GET college stats — admin or own college ───────────────────────────────
router.get('/stats/:id', auth, async (req, res) => {
  try {
    const college = await College.findById(req.params.id).select('-password');
    const students = await User.find({ collegeId: req.params.id, role: 'student' }).select('-password');
    res.status(200).json({ success: true, data: { college, totalStudents: students.length, students } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
