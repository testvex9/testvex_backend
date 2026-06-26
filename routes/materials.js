import express from 'express';
import auth, { roleCheck } from '../middleware/auth.js';
import Material from '../models/Material.js';
import User from '../models/User.js';

const router = express.Router();

// GET all materials
// - admin: all
// - college: only uploadedByCollege = their id
// - student: admin-uploaded (uploadedByCollege is null) that pass access control
//            OR college-uploaded where uploadedByCollege = student's college
router.get('/', auth, async (req, res) => {
  try {
    const { type } = req.query;
    const filter = type ? { type } : {};

    if (req.user.role === 'student') {
      const user = await User.findById(req.user.id).lean();

      // College-uploaded: only this student's college
      // Admin-uploaded (uploadedByCollege null/missing): use access control
      filter.$or = [
        // College-uploaded — must match student's college exactly
        { uploadedByCollege: user?.collegeId },
        // Admin-uploaded (no college) — open access (all arrays empty)
        {
          uploadedByCollege: null,
          accessColleges:  { $size: 0 },
          accessCourses:   { $size: 0 },
          accessBranches:  { $size: 0 },
        },
        // Admin-uploaded — scoped to student's college
        { uploadedByCollege: null, accessColleges: user?.collegeId },
        // Admin-uploaded — scoped to student's course
        { uploadedByCollege: null, accessCourses: user?.course },
        // Admin-uploaded — scoped to student's branch
        { uploadedByCollege: null, accessBranches: user?.branch },
      ];
    } else if (req.user.role === 'college') {
      filter.uploadedByCollege = req.user.collegeId;
    }

    const materials = await Material.find(filter).select('-fileData').sort({ createdAt: -1 });
    res.json({ success: true, data: materials });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET single material (with fileData for download)
router.get('/:id', auth, async (req, res) => {
  try {
    const material = await Material.findById(req.params.id);
    if (!material) return res.status(404).json({ success: false, message: 'Material not found' });

    if (req.user.role === 'student') {
      const user = await User.findById(req.user.id).lean();

      // College-uploaded: must be student's college
      if (material.uploadedByCollege) {
        if (material.uploadedByCollege.toString() !== user?.collegeId?.toString()) {
          return res.status(403).json({ success: false, message: 'Access denied' });
        }
      } else {
        // Admin-uploaded: check access arrays
        const hasCollege = !material.accessColleges?.length || material.accessColleges.some(c => c.toString() === user?.collegeId?.toString());
        const hasCourse  = !material.accessCourses?.length  || material.accessCourses.includes(user?.course);
        const hasBranch  = !material.accessBranches?.length || material.accessBranches.includes(user?.branch);
        if (!(hasCollege && hasCourse && hasBranch)) {
          return res.status(403).json({ success: false, message: 'Access denied' });
        }
      }
    } else if (req.user.role === 'college') {
      if (material.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    res.json({ success: true, data: material });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST upload — admin or college
router.post('/', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const { title, originalName, type, size, fileData, category, accessColleges, accessCourses, accessBranches } = req.body;
    if (!fileData) return res.status(400).json({ success: false, message: 'File data is required' });
    if (!['pdf', 'ppt'].includes(type)) return res.status(400).json({ success: false, message: 'Invalid type' });

    const materialData = {
      title: title || originalName,
      originalName, type, size,
      category: category || '',
      fileData,
      uploadedBy: req.user.id,
    };

    if (req.user.role === 'college') {
      // College upload: lock to their own college students
      materialData.uploadedByCollege = req.user.collegeId;
      materialData.accessColleges = [req.user.collegeId];
      materialData.accessCourses  = accessCourses  || [];
      materialData.accessBranches = accessBranches || [];
    } else {
      // Admin upload: use provided access control
      materialData.accessColleges = accessColleges || [];
      materialData.accessCourses  = accessCourses  || [];
      materialData.accessBranches = accessBranches || [];
    }

    const material = await Material.create(materialData);
    const { fileData: _fd, ...meta } = material.toObject();
    res.status(201).json({ success: true, message: 'Material uploaded successfully', data: meta });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT update — admin or college (college only their own)
router.put('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const material = await Material.findById(req.params.id);
    if (!material) return res.status(404).json({ success: false, message: 'Material not found' });
    if (req.user.role === 'college' && material.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const { title, category, accessColleges, accessCourses, accessBranches } = req.body;
    const updateData = { title, category, accessCourses, accessBranches };
    if (req.user.role === 'admin') updateData.accessColleges = accessColleges;
    const updated = await Material.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true }).select('-fileData');
    res.json({ success: true, message: 'Updated', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE — admin or college (college only their own)
router.delete('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const material = await Material.findById(req.params.id);
    if (!material) return res.status(404).json({ success: false, message: 'Material not found' });
    if (req.user.role === 'college' && material.uploadedByCollege?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    await Material.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Material deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
