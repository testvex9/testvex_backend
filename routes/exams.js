import express from 'express';
import auth, { roleCheck } from '../middleware/auth.js';
import Exam from '../models/Exam.js';
import Question from '../models/Question.js';

const router = express.Router();

// GET all exams
// - admin: all exams
// - college: only their own exams (collegeId matches)
// - student: only published exams for their college OR admin exams (no collegeId) that pass section access
router.get('/', auth, async (req, res) => {
  try {
    let filter = {};

    if (req.user.role === 'student') {
      filter.isPublished = true;
      // Students see:
      //   1. College exams scoped to their college
      //   2. Admin-created exams (no collegeId set)
      filter.$or = [
        { collegeId: null },
        { collegeId: { $exists: false } },
        { collegeId: req.user.collegeId },
      ];
    } else if (req.user.role === 'college') {
      filter.collegeId = req.user.collegeId;
    }

    if (req.query.published === 'true') filter.isPublished = true;
    // Filter by mode — when 'competitive', also include legacy exams with no mode field
    if (req.query.mode) {
      if (req.query.mode === 'competitive') {
        filter.$and = filter.$and || [];
        filter.$and.push({ $or: [{ mode: 'competitive' }, { mode: { $exists: false } }, { mode: null }] });
      } else {
        filter.mode = req.query.mode;
      }
    }

    const exams = await Exam.find(filter).populate('createdBy', 'name email').sort({ createdAt: -1 });
    res.json({ success: true, data: exams });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET exam by ID
router.get('/:id', auth, async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id).populate('createdBy', 'name email');
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });

    // College can only see their own exams
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    // Student can only see published exams belonging to their college or admin exams
    if (req.user.role === 'student') {
      if (!exam.isPublished) return res.status(403).json({ success: false, message: 'Exam not published' });
      if (exam.collegeId && exam.collegeId.toString() !== req.user.collegeId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    res.json({ success: true, data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// CREATE exam — admin or college
router.post('/', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const { title, description, duration, mode } = req.body;
    const examData = {
      title, description,
      duration: duration || 180,
      mode: mode || 'competitive',
      sections: [], totalQuestions: 0, totalMarks: 0,
      createdBy: req.user.id,
    };
    if (req.user.role === 'college') {
      examData.collegeId = req.user.collegeId;
    }
    const exam = await Exam.create(examData);
    res.status(201).json({ success: true, message: 'Exam created successfully', data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ADD section
router.post('/:id/sections', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const { name, duration, questionsToAttempt, maxAttempts, isAccessible, allowedCourses, allowedBranches, allowedColleges } = req.body;
    exam.sections.push({
      name,
      duration:           parseInt(duration) || 60,
      questions:          [],
      totalMarks:         0,
      questionsToAttempt: parseInt(questionsToAttempt) || 0,
      maxAttempts:        parseInt(maxAttempts) || 0,
      isAccessible:       isAccessible !== false,
      allowedCourses:     Array.isArray(allowedCourses)  ? allowedCourses  : [],
      allowedBranches:    Array.isArray(allowedBranches) ? allowedBranches : [],
      allowedColleges:    Array.isArray(allowedColleges) ? allowedColleges : [],
    });
    await exam.save();
    res.status(201).json({ success: true, message: 'Section added', data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// UPDATE section
router.put('/:id/sections/:sectionId', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const sec = exam.sections.id(req.params.sectionId);
    if (!sec) return res.status(404).json({ success: false, message: 'Section not found' });
    const { name, duration, questionsToAttempt, maxAttempts, isAccessible, allowedCourses, allowedBranches, allowedColleges } = req.body;
    if (name !== undefined)               sec.name               = name;
    if (duration !== undefined)           sec.duration           = parseInt(duration) || 60;
    if (questionsToAttempt !== undefined) sec.questionsToAttempt = parseInt(questionsToAttempt) || 0;
    if (maxAttempts !== undefined)        sec.maxAttempts        = parseInt(maxAttempts) || 0;
    if (isAccessible !== undefined)       sec.isAccessible       = Boolean(isAccessible);
    if (Array.isArray(allowedCourses))    sec.allowedCourses     = allowedCourses;
    if (Array.isArray(allowedBranches))   sec.allowedBranches    = allowedBranches;
    if (Array.isArray(allowedColleges))   sec.allowedColleges    = allowedColleges;
    await exam.save();
    res.json({ success: true, message: 'Section updated', data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// DELETE section
router.delete('/:id/sections/:sectionId', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const sec = exam.sections.id(req.params.sectionId);
    if (!sec) return res.status(404).json({ success: false, message: 'Section not found' });
    exam.totalMarks     = Math.max(0, exam.totalMarks     - (sec.totalMarks        || 0));
    exam.totalQuestions = Math.max(0, exam.totalQuestions - (sec.questions?.length || 0));
    sec.deleteOne();
    await exam.save();
    await Question.deleteMany({ examId: req.params.id, sectionId: req.params.sectionId });
    res.json({ success: true, message: 'Section deleted', data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// UPDATE exam
router.put('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const updated = await Exam.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    res.json({ success: true, message: 'Exam updated successfully', data: updated });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// PUBLISH
router.put('/:id/publish', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    if (exam.totalQuestions === 0)
      return res.status(400).json({ success: false, message: 'Cannot publish: exam has no questions' });
    exam.isPublished = true;
    await exam.save();
    res.json({ success: true, message: 'Exam published', data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// UNPUBLISH
router.put('/:id/unpublish', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    exam.isPublished = false;
    await exam.save();
    res.json({ success: true, message: 'Exam unpublished', data: exam });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// DELETE exam
router.delete('/:id', auth, roleCheck('admin', 'college'), async (req, res) => {
  try {
    const exam = await Exam.findById(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    if (req.user.role === 'college' && exam.collegeId?.toString() !== req.user.collegeId?.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    await Exam.findByIdAndDelete(req.params.id);
    await Question.deleteMany({ examId: req.params.id });
    res.json({ success: true, message: 'Exam deleted successfully' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

export default router;
