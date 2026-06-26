import express from 'express';
import auth, { roleCheck } from '../middleware/auth.js';
import Attempt from '../models/Attempt.js';
import Question from '../models/Question.js';

const router = express.Router();

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/student/:studentId  — all attempts for a student
// ─────────────────────────────────────────────────────────────────────────────
router.get('/student/:studentId', auth, async (req, res) => {
  try {
    const attempts = await Attempt.find({ studentId: req.params.studentId })
      .populate('examId', 'title totalMarks mode')
      .sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: attempts });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/count  — how many completed attempts for (studentId, examId)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/count', auth, async (req, res) => {
  try {
    const { examId } = req.query;
    if (!examId) return res.status(400).json({ success: false, message: 'examId required' });
    const studentId = req.user.id;
    const count = await Attempt.countDocuments({ studentId, examId, status: 'completed' });
    res.json({ success: true, data: { count } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/exam/:examId/stats  — admin stats for an exam
// ─────────────────────────────────────────────────────────────────────────────
router.get('/exam/:examId/stats', auth, roleCheck('admin'), async (req, res) => {
  try {
    const attempts = await Attempt.find({ examId: req.params.examId, status: 'completed' })
      .populate('studentId', 'name email')
      .populate('examId', 'title totalMarks')
      .sort({ createdAt: -1 });

    const totalCorrect    = attempts.reduce((s, a) => s + (a.correctAnswers   || 0), 0);
    const totalIncorrect  = attempts.reduce((s, a) => s + (a.wrongAnswers     || 0), 0);
    const totalUnanswered = attempts.reduce((s, a) => s + (a.skippedQuestions || 0), 0);
    const avgScore        = attempts.length
      ? attempts.reduce((s, a) => s + (a.obtainedMarks || 0), 0) / attempts.length : 0;

    const recentAttempts = attempts.slice(0, 10).map(a => ({
      _id:         a._id,
      studentName: a.studentId?.name || '—',
      examTitle:   a.examId?.title   || '—',
      score:       a.obtainedMarks   ?? '—',
      totalMarks:  a.totalDisplayedMarks ?? a.examId?.totalMarks ?? '—',
      createdAt:   a.createdAt,
    }));

    res.status(200).json({
      success: true,
      data: { totalAttempts: attempts.length, totalCorrect, totalIncorrect, totalUnanswered, averageScore: parseFloat(avgScore.toFixed(2)), recentAttempts },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/admin/results  — filtered results for admin panel
// ─────────────────────────────────────────────────────────────────────────────
router.get('/admin/results', auth, roleCheck('admin'), async (req, res) => {
  try {
    const { collegeId, course, branch, examId, allAttempts } = req.query;
    const showAll = allAttempts === 'true'; // when true, show every attempt; when false (default), best per student per exam

    const studentFilter = { role: 'student' };
    if (collegeId) studentFilter.collegeId = collegeId;
    if (course)    studentFilter.course    = course;
    if (branch)    studentFilter.branch    = branch;

    const User = (await import('../models/User.js')).default;

    // Fetch students with their college name populated
    const students = await User.find(studentFilter)
      .select('-password')
      .populate('collegeId', 'name');

    const studentIds = students.map(s => s._id);

    // Build a fast lookup map: studentId → student record
    const stuMap = {};
    students.forEach(s => { stuMap[s._id.toString()] = s; });

    const attemptFilter = { studentId: { $in: studentIds }, status: 'completed' };
    if (examId) attemptFilter.examId = examId;

    const attempts = await Attempt.find(attemptFilter)
      .populate('examId', 'title totalMarks mode')
      .populate('studentId', 'name regNo course branch')
      .sort({ obtainedMarks: -1 });

    // Exclude practice mode
    const competitive = attempts.filter(a => (a.examId?.mode || 'competitive') !== 'practice');

    // ── Deduplicate: keep only the BEST attempt per student per exam ──────
    // A student who attempted the same exam 3 times should appear only once
    // (with their best score), not 3 times.
    // When showAll=true, skip deduplication and show every attempt.
    let deduped;
    if (showAll) {
      deduped = [...competitive].sort((a, b) => (b.obtainedMarks || 0) - (a.obtainedMarks || 0));
    } else {
      const bestMap = {}; // key: `${studentId}__${examId}`
      competitive.forEach(a => {
        const sid = a.studentId?._id?.toString() || a.studentId?.toString();
        const eid = a.examId?._id?.toString()    || a.examId?.toString();
        if (!sid || !eid) return;
        const key  = `${sid}__${eid}`;
        const prev = bestMap[key];
        if (!prev || (a.obtainedMarks || 0) > (prev.obtainedMarks || 0)) {
          bestMap[key] = a;
        }
      });
      deduped = Object.values(bestMap).sort((a, b) => (b.obtainedMarks || 0) - (a.obtainedMarks || 0));
    }

    const rows = deduped.map((a, idx) => {
      const sid  = a.studentId?._id?.toString() || a.studentId?.toString();
      const stu  = a.studentId;                // populated fields: name, regNo, course, branch
      const stuRec = stuMap[sid] || {};        // has collegeName via populated collegeId

      const displayedTotal = a.totalDisplayedMarks ?? a.examId?.totalMarks ?? null;
      const pct = (displayedTotal && displayedTotal > 0)
        ? (((a.obtainedMarks || 0) / displayedTotal) * 100).toFixed(2) + '%'
        : '—';

      return {
        attemptId:      String(a._id),
        rank:           idx + 1,
        studentName:    stu?.name   || stuRec?.name   || '—',
        regNo:          stu?.regNo  || stuRec?.regNo  || '—',
        course:         stu?.course || stuRec?.course || '—',
        branch:         stu?.branch || stuRec?.branch || '—',
        collegeName:    stuRec?.collegeId?.name || '—',   // from the Map, always populated
        examTitle:      a.examId?.title    || '—',
        totalMarks:     displayedTotal     ?? '—',
        obtainedMarks:  a.obtainedMarks    ?? '—',
        percentage:     pct,
        correctAnswers: a.correctAnswers   ?? '—',
        wrongAnswers:   a.wrongAnswers     ?? '—',
        skipped:        a.skippedQuestions ?? '—',
        attemptedOn:    a.createdAt ? new Date(a.createdAt).toLocaleDateString('en-IN') : '—',
      };
    });

    res.json({ success: true, data: rows, total: rows.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/ranks  — leaderboard (competitive only)
//   ?examId=<id>    → per-exam rank (best attempt per student)
//   (no examId)     → overall rank (sum of best scores across all exams)
//   ?collegeId=<id> → optional college filter
// MUST be defined BEFORE /:id so "ranks" is not treated as a Mongo ObjectId
// ─────────────────────────────────────────────────────────────────────────────
router.get('/ranks', auth, async (req, res) => {
  try {
    const { examId, collegeId } = req.query;
    const Exam = (await import('../models/Exam.js')).default;
    const User = (await import('../models/User.js')).default;

    // Build student filter
    const studentFilter = { role: 'student' };
    if (collegeId) studentFilter.collegeId = collegeId;
    // College role: auto-scope to their own college
    if (req.user.role === 'college') studentFilter.collegeId = req.user.collegeId;

    const students = await User.find(studentFilter)
      .select('name regNo course branch collegeId')
      .populate('collegeId', 'name');
    const studentIds = students.map(s => s._id.toString());

    // Fetch completed attempts (scoped to exam if provided)
    const attemptFilter = { status: 'completed' };
    if (examId) attemptFilter.examId = examId;

    const attempts = await Attempt.find(attemptFilter)
      .populate({ path: 'examId', select: 'title totalMarks mode' })
      .lean();

    // Keep only competitive-exam attempts for students in scope
    const compAttempts = attempts.filter(a =>
      (a.examId?.mode || 'competitive') === 'competitive' &&
      studentIds.includes(a.studentId?.toString())
    );

    const stuMap = {};
    students.forEach(s => { stuMap[s._id.toString()] = s; });

    // ── PER-EXAM ──────────────────────────────────────────────────────────
    if (examId) {
      const bestByStudent = {};
      compAttempts.forEach(a => {
        const sid = a.studentId?.toString();
        if (!sid) return;
        const prev = bestByStudent[sid];
        if (!prev || (a.obtainedMarks || 0) > (prev.obtainedMarks || 0)) bestByStudent[sid] = a;
      });

      const rows = Object.values(bestByStudent)
        .sort((a, b) => (b.obtainedMarks || 0) - (a.obtainedMarks || 0))
        .map((a, idx) => {
          const sid   = a.studentId?.toString();
          const stu   = stuMap[sid] || {};
          const total = a.totalDisplayedMarks ?? a.examId?.totalMarks ?? 0;
          const pct   = total > 0 ? parseFloat(((a.obtainedMarks || 0) / total * 100).toFixed(2)) : 0;
          return {
            rank: idx + 1, studentId: sid,
            studentName: stu.name || '—', regNo: stu.regNo || '—',
            course: stu.course || '—', branch: stu.branch || '—',
            collegeName: stu.collegeId?.name || '—',
            examTitle: a.examId?.title || '—',
            obtainedMarks: a.obtainedMarks ?? 0, totalMarks: total,
            percentage: pct, correctAnswers: a.correctAnswers ?? 0,
            wrongAnswers: a.wrongAnswers ?? 0, skipped: a.skippedQuestions ?? 0,
          };
        });

      const exams = await Exam.find({ mode: { $ne: 'practice' }, isPublished: true }).select('title').lean();
      return res.json({ success: true, type: 'per-exam', examId, data: rows, exams });
    }

    // ── OVERALL ───────────────────────────────────────────────────────────
    // Best attempt per (student, exam), then sum across exams
    const bestMap = {};
    compAttempts.forEach(a => {
      const sid = a.studentId?.toString();
      const eid = a.examId?._id?.toString() || a.examId?.toString();
      if (!sid || !eid) return;
      const key = `${sid}__${eid}`;
      const prev = bestMap[key];
      if (!prev || (a.obtainedMarks || 0) > (prev.obtainedMarks || 0)) bestMap[key] = a;
    });

    const totalByStudent = {};
    Object.values(bestMap).forEach(a => {
      const sid = a.studentId?.toString();
      if (!sid) return;
      if (!totalByStudent[sid]) totalByStudent[sid] = { totalScore: 0, totalMax: 0, examCount: 0 };
      totalByStudent[sid].totalScore += (a.obtainedMarks || 0);
      totalByStudent[sid].totalMax   += (a.totalDisplayedMarks ?? a.examId?.totalMarks ?? 0);
      totalByStudent[sid].examCount  += 1;
    });

    const rows = Object.entries(totalByStudent)
      .map(([sid, data]) => {
        const stu = stuMap[sid] || {};
        const pct = data.totalMax > 0 ? parseFloat((data.totalScore / data.totalMax * 100).toFixed(2)) : 0;
        return {
          studentId: sid,
          studentName: stu.name || '—', regNo: stu.regNo || '—',
          course: stu.course || '—', branch: stu.branch || '—',
          collegeName: stu.collegeId?.name || '—',
          totalScore: parseFloat(data.totalScore.toFixed(2)),
          totalMax: data.totalMax, percentage: pct, examCount: data.examCount,
        };
      })
      .sort((a, b) => b.totalScore - a.totalScore)
      .map((row, idx) => ({ ...row, rank: idx + 1 }));

    const exams = await Exam.find({ mode: { $ne: 'practice' }, isPublished: true }).select('title').lean();
    res.json({ success: true, type: 'overall', data: rows, exams });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /attempts/:id  — admin deletes a result
// ─────────────────────────────────────────────────────────────────────────────
router.delete('/:id', auth, roleCheck('admin'), async (req, res) => {
  try {
    const attempt = await Attempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });
    await Attempt.findByIdAndDelete(req.params.id);
    res.status(200).json({ success: true, message: 'Result deleted — student can now retake the exam.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/:id  — single attempt
// ─────────────────────────────────────────────────────────────────────────────
router.get('/:id', auth, async (req, res) => {
  try {
    const attempt = await Attempt.findById(req.params.id)
      .populate('studentId', 'name email')
      .populate('examId', 'title');
    if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });
    res.status(200).json({ success: true, data: attempt });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /attempts/:id/review  — full review with questions + answers
// ─────────────────────────────────────────────────────────────────────────────
router.get('/:id/review', auth, async (req, res) => {
  try {
    const attempt = await Attempt.findById(req.params.id)
      .populate('studentId', 'name email regNo')
      .populate('examId', 'title totalMarks');
    if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });

    const requesterId = req.user.id.toString();
    const studentId   = attempt.studentId?._id?.toString() || attempt.studentId?.toString();
    if (req.user.role !== 'admin' && requesterId !== studentId)
      return res.status(403).json({ success: false, message: 'Access denied' });

    const questionIds = attempt.sectionAttempts.flatMap(s => s.answers.map(a => a.questionId));
    const questions   = await Question.find({ _id: { $in: questionIds } });
    const qMap = {};
    questions.forEach(q => { qMap[q._id.toString()] = q; });

    const sections = attempt.sectionAttempts.map(section => ({
      sectionId: section.sectionId,
      answers: section.answers.map(ans => {
        const q = qMap[ans.questionId?.toString()];
        if (!q) return null;
        const selectedAnswer = ans.selectedAnswer;
        const correctAnswer  = q.correctAnswer;
        let result = 'skipped';
        if (selectedAnswer && !(Array.isArray(selectedAnswer) && selectedAnswer.length === 0))
          result = JSON.stringify(selectedAnswer) === JSON.stringify(correctAnswer) ? 'correct' : 'wrong';
        return {
          questionId: q._id, questionText: q.text, questionType: q.type,
          options: q.options, imageUrl: q.imageUrl || null,
          marks: q.marks, negativeMarks: q.negativeMarks,
          correctAnswer, selectedAnswer, explanation: q.explanation || null,
          result,
          marksObtained: result === 'correct' ? q.marks : result === 'wrong' ? -(q.negativeMarks || 0) : 0,
        };
      }).filter(Boolean),
    }));

    res.status(200).json({
      success: true,
      data: {
        attempt: {
          _id: attempt._id, status: attempt.status,
          obtainedMarks: attempt.obtainedMarks,
          totalDisplayedMarks: attempt.totalDisplayedMarks,
          correctAnswers: attempt.correctAnswers,
          wrongAnswers: attempt.wrongAnswers,
          skippedQuestions: attempt.skippedQuestions,
          startTime: attempt.startTime, endTime: attempt.endTime,
          examId: attempt.examId, studentId: attempt.studentId, rank: attempt.rank,
        },
        sections,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /attempts  — start a new attempt
// ─────────────────────────────────────────────────────────────────────────────
router.post('/', auth, roleCheck('student'), async (req, res) => {
  try {
    const { examId } = req.body;
    const Exam = (await import('../models/Exam.js')).default;
    const exam = await Exam.findById(examId);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });

    const maxAttempts = (exam.sections || []).reduce((max, s) => {
      const v = s.maxAttempts || 0;
      if (v === 0) return max;
      return max === 0 ? v : Math.min(max, v);
    }, 0);

    if (maxAttempts > 0) {
      const done = await Attempt.countDocuments({ studentId: req.user.id, examId, status: 'completed' });
      if (done >= maxAttempts) {
        return res.status(403).json({
          success: false,
          message: `You have used all ${maxAttempts} allowed attempt(s) for this exam.`,
        });
      }
    }

    const attempt = await Attempt.create({
      studentId: req.user.id, examId,
      status: 'in-progress', startTime: new Date(), sectionAttempts: [],
    });
    res.status(201).json({ success: true, message: 'Exam attempt started', data: attempt });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /attempts/:id  — save answers
// ─────────────────────────────────────────────────────────────────────────────
router.put('/:id', auth, roleCheck('student'), async (req, res) => {
  try {
    const { sectionAttempts } = req.body;
    const attempt = await Attempt.findByIdAndUpdate(req.params.id, { sectionAttempts }, { new: true });
    res.status(200).json({ success: true, message: 'Answers saved', data: attempt });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /attempts/:id/submit  — grade and complete attempt
// ─────────────────────────────────────────────────────────────────────────────
router.post('/:id/submit', auth, roleCheck('student'), async (req, res) => {
  try {
    const attempt = await Attempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });

    let obtainedMarks = 0, totalDisplayedMarks = 0, totalDisplayedQuestions = 0;
    let correctAnswers = 0, wrongAnswers = 0, skippedQuestions = 0;

    for (const section of attempt.sectionAttempts) {
      for (const answer of section.answers) {
        const question = await Question.findById(answer.questionId);
        if (!question) continue;

        totalDisplayedQuestions += 1;
        totalDisplayedMarks     += question.marks || 0;

        const sel = answer.selectedAnswer;
        const isEmpty = !sel || sel === '' || (Array.isArray(sel) && sel.length === 0);

        if (isEmpty) {
          skippedQuestions += 1;
        } else if (JSON.stringify(sel) === JSON.stringify(question.correctAnswer)) {
          correctAnswers += 1;
          obtainedMarks  += question.marks || 0;
        } else {
          wrongAnswers   += 1;
          obtainedMarks  -= question.negativeMarks || 0;
        }
      }
    }

    const percentage = totalDisplayedMarks > 0
      ? parseFloat(((obtainedMarks / totalDisplayedMarks) * 100).toFixed(2))
      : 0;

    attempt.status                  = 'completed';
    attempt.endTime                 = new Date();
    attempt.obtainedMarks           = obtainedMarks;
    attempt.totalDisplayedMarks     = totalDisplayedMarks;
    attempt.totalDisplayedQuestions = totalDisplayedQuestions;
    attempt.percentage              = percentage;
    attempt.correctAnswers          = correctAnswers;
    attempt.wrongAnswers            = wrongAnswers;
    attempt.skippedQuestions        = skippedQuestions;
    attempt.questionsAttempted      = correctAnswers + wrongAnswers;

    await attempt.save();
    res.status(200).json({ success: true, message: 'Exam submitted successfully', data: attempt });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
