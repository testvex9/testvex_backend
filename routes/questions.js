import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import * as XLSX from 'xlsx';
import { fileURLToPath } from 'url';
import auth, { roleCheck } from '../middleware/auth.js';
import Question from '../models/Question.js';
import Exam from '../models/Exam.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// ── Image storage ─────────────────────────────────────────────────────────────
const IMG_DIR = path.join(__dirname, '..', 'uploads', 'questions');
if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR, { recursive: true });

const imageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, IMG_DIR),
  filename:    (_req, file,  cb) => cb(null, `${Date.now()}-${Math.round(Math.random()*1e9)}${path.extname(file.originalname)}`),
});
const imageUpload = multer({
  storage: imageStorage,
  fileFilter: (_req, file, cb) => {
    /^image\//.test(file.mimetype) ? cb(null, true) : cb(new Error('Only image files allowed'));
  },
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

// ── Excel (memory) ────────────────────────────────────────────────────────────
const excelUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const ok = /spreadsheet|excel|csv/.test(file.mimetype) || /\.(xlsx|xls|csv)$/i.test(file.originalname);
    ok ? cb(null, true) : cb(new Error('Only Excel/CSV files allowed'));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ── Helpers ───────────────────────────────────────────────────────────────────
const col = (row, ...keys) => {
  for (const k of keys) {
    const val = row[k] ?? row[k.toLowerCase()] ?? row[k.toUpperCase()];
    if (val !== undefined && val !== '') return String(val).trim();
  }
  return '';
};

// ─────────────────────────────────────────────────────────────────────────────
// GET questions by exam + section
router.get('/exam/:examId/section/:sectionId', async (req, res) => {
  try {
    const questions = await Question.find({ examId: req.params.examId, sectionId: req.params.sectionId });
    res.json({ success: true, data: questions });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET all questions for an exam
router.get('/exam/:examId', async (req, res) => {
  try {
    const questions = await Question.find({ examId: req.params.examId });
    res.json({ success: true, data: questions });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── SERVE question image ──────────────────────────────────────────────────────
router.get('/:id/image', auth, async (req, res) => {
  try {
    const q = await Question.findById(req.params.id);
    if (!q || !q.imageUrl) return res.status(404).json({ success: false, message: 'No image' });
    const fp = path.join(IMG_DIR, path.basename(q.imageUrl));
    if (!fs.existsSync(fp)) return res.status(404).json({ success: false, message: 'File not found' });
    const ext = path.extname(fp).toLowerCase();
    const mime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' }[ext] || 'image/jpeg';
    res.setHeader('Content-Type', mime);
    fs.createReadStream(fp).pipe(res);
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── CREATE single question (with optional image) ──────────────────────────────
router.post('/', auth, roleCheck('admin', 'college'), imageUpload.single('image'), async (req, res) => {
  try {
    const { examId, sectionId, text, type, options, correctAnswer, marks, negativeMarks, explanation } = req.body;

    if (!text && !req.file) {
      return res.status(400).json({ success: false, message: 'Question must have text or an image' });
    }

    // ── Duplicate check ──────────────────────────────────────────────────────
    // A question is a duplicate if the same text (or imageUrl filename) already
    // exists in this exam + section.
    if (text && text.trim()) {
      const existing = await Question.findOne({
        examId,
        sectionId,
        text: { $regex: `^${text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
      });
      if (existing) {
        if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(409).json({ success: false, message: 'Duplicate question: this question text already exists in this section.' });
      }
    }
    // ────────────────────────────────────────────────────────────────────────

    const question = await Question.create({
      examId, sectionId, text, type,
      options:        typeof options === 'string' ? JSON.parse(options) : (options || []),
      correctAnswer:  typeof correctAnswer === 'string' && correctAnswer.startsWith('[')
                        ? JSON.parse(correctAnswer) : correctAnswer,
      marks:         parseInt(marks)         || 1,
      negativeMarks: parseInt(negativeMarks) || 0,
      explanation:   explanation || '',
      imageUrl:      req.file ? req.file.filename : null,
    });

    // Update exam totals + section questions array
    const exam = await Exam.findById(examId);
    if (exam) {
      const section = exam.sections.id(sectionId);
      if (section) {
        section.questions.push(question._id);
        section.totalMarks = (section.totalMarks || 0) + (parseInt(marks) || 1);
      }
      exam.totalQuestions += 1;
      exam.totalMarks     += (parseInt(marks) || 1);
      await exam.save();
    }

    res.status(201).json({ success: true, message: 'Question created', data: question });
  } catch (err) {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── BULK upload questions from Excel ─────────────────────────────────────────
// Required query params: ?examId=&sectionId=
// Excel columns (text): Text | Type | OptionA | OptionB | OptionC | OptionD | CorrectAnswer | Marks | NegativeMarks | Explanation
// Excel columns (image): ImageURL | Type | OptionA | OptionB | OptionC | OptionD | CorrectAnswer | Marks | NegativeMarks | Explanation
router.post('/bulk-upload', auth, roleCheck('admin', 'college'), excelUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' });
    const { examId, sectionId } = req.query;
    if (!examId || !sectionId) return res.status(400).json({ success: false, message: 'examId and sectionId are required' });

    const exam = await Exam.findById(examId);
    if (!exam) return res.status(404).json({ success: false, message: 'Exam not found' });
    const section = exam.sections.id(sectionId);
    if (!section) return res.status(404).json({ success: false, message: 'Section not found' });

    const wb   = XLSX.read(req.file.buffer, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    if (!rows.length) return res.status(400).json({ success: false, message: 'Excel file is empty' });

    const results = { created: 0, skipped: 0, errors: [] };

    // ── Pre-load ALL existing questions for this section ONCE ──────────────
    // This replaces the per-row DB query (N queries → 1 query).
    // Normalize text to lowercase + collapsed whitespace for reliable matching.
    const normalize = (str) => str ? str.toLowerCase().replace(/\s+/g, ' ').trim() : '';

    const existingQuestions = await Question.find({ examId, sectionId })
      .select('text imageUrl')
      .lean();

    // Build fast O(1) lookup Sets
    const existingTexts     = new Set(existingQuestions.map(q => normalize(q.text)));
    const existingImageUrls = new Set(existingQuestions.map(q => q.imageUrl).filter(Boolean));

    // Also track questions added in THIS upload to catch intra-batch duplicates
    const batchTexts     = new Set();
    const batchImageUrls = new Set();

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];

      // Support both Text-based and ImageURL-based rows
      const text     = col(row, 'Text', 'Question', 'QuestionText', 'Question Text');
      const imageUrl = col(row, 'ImageURL', 'Image URL', 'ImageUrl', 'image_url', 'imageurl');

      // Skip rows that have neither text nor image URL
      if (!text && !imageUrl) { results.skipped++; continue; }

      const rawType = col(row, 'Type', 'QuestionType', 'Question Type') || 'mcq';
      const type    = rawType.toLowerCase().includes('ms') ? 'msq' : 'mcq';

      const optA = col(row, 'OptionA', 'Option A', 'A');
      const optB = col(row, 'OptionB', 'Option B', 'B');
      const optC = col(row, 'OptionC', 'Option C', 'C');
      const optD = col(row, 'OptionD', 'Option D', 'D');
      const optE = col(row, 'OptionE', 'Option E', 'E');

      const options = [
        optA && { id: 'A', text: optA },
        optB && { id: 'B', text: optB },
        optC && { id: 'C', text: optC },
        optD && { id: 'D', text: optD },
        optE && { id: 'E', text: optE },
      ].filter(Boolean);

      const rawAnswer  = col(row, 'CorrectAnswer', 'Correct Answer', 'Answer');
      const correctAnswer = type === 'msq'
        ? rawAnswer.split(/[,;]/).map(s => s.trim().toUpperCase()).filter(Boolean)
        : rawAnswer.trim().toUpperCase();

      const marks         = parseInt(col(row, 'Marks', 'marks')) || 4;
      const negativeMarks = parseInt(col(row, 'NegativeMarks', 'Negative Marks', 'NegMarks')) || 1;
      const explanation   = col(row, 'Explanation', 'explanation', 'Reason');

      try {
        const questionData = {
          examId, sectionId, text, type, options, correctAnswer,
          marks, negativeMarks, explanation: explanation || '',
        };
        // Store image URL directly if provided (external URL, not uploaded file)
        if (imageUrl) questionData.imageUrl = imageUrl;

        // ── Duplicate check (O(1) Set lookup — no per-row DB query) ──────
        const normText = normalize(text);
        if (text && (existingTexts.has(normText) || batchTexts.has(normText))) {
          results.errors.push(`Row ${idx + 2}: Duplicate — "${text.substring(0, 60)}${text.length > 60 ? '\u2026' : ''}" already exists`);
          results.skipped++;
          continue;
        }
        if (imageUrl && (existingImageUrls.has(imageUrl) || batchImageUrls.has(imageUrl))) {
          results.errors.push(`Row ${idx + 2}: Duplicate image URL — already exists in this section`);
          results.skipped++;
          continue;
        }
        // ──────────────────────────────────────────────────────────────────

        const question = await Question.create(questionData);
        section.questions.push(question._id);
        section.totalMarks = (section.totalMarks || 0) + marks;
        exam.totalQuestions += 1;
        exam.totalMarks     += marks;
        // Track this question so later rows in the same batch are deduplicated
        if (text)     batchTexts.add(normText);
        if (imageUrl) batchImageUrls.add(imageUrl);
        results.created++;
      } catch (err) {
        results.errors.push(`Row ${idx + 2}: ${err.message}`);
        results.skipped++;
      }
    }

    await exam.save();
    res.json({ success: true, message: `${results.created} questions imported`, data: results });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── UPDATE question ───────────────────────────────────────────────────────────
router.put('/:id', auth, roleCheck('admin', 'college'), imageUpload.single('image'), async (req, res) => {
  try {
    const existing = await Question.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Question not found' });

    const oldMarks = existing.marks || 0;
    const newMarks = req.body.marks != null ? parseInt(req.body.marks) : oldMarks;
    const diff     = newMarks - oldMarks;

    const update = { ...req.body };
    if (req.file) {
      // Remove old image if exists
      if (existing.imageUrl) {
        const old = path.join(IMG_DIR, path.basename(existing.imageUrl));
        if (fs.existsSync(old)) fs.unlinkSync(old);
      }
      update.imageUrl = req.file.filename;
    }

    const question = await Question.findByIdAndUpdate(req.params.id, update, { new: true });

    if (diff !== 0) {
      const exam = await Exam.findById(existing.examId);
      if (exam) {
        const section = exam.sections.id(existing.sectionId);
        if (section) section.totalMarks = (section.totalMarks || 0) + diff;
        exam.totalMarks = (exam.totalMarks || 0) + diff;
        await exam.save();
      }
    }

    res.json({ success: true, message: 'Question updated', data: question });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── DELETE question ───────────────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const question = await Question.findByIdAndDelete(req.params.id);
    if (!question) return res.status(404).json({ success: false, message: 'Question not found' });

    // Remove image file if exists
    if (question.imageUrl) {
      const fp = path.join(IMG_DIR, path.basename(question.imageUrl));
      if (fs.existsSync(fp)) { try { fs.unlinkSync(fp); } catch(_) {} }
    }

    const exam = await Exam.findById(question.examId);
    if (exam) {
      const section = exam.sections.id(question.sectionId);
      if (section) {
        section.questions  = section.questions.filter(q => q.toString() !== question._id.toString());
        section.totalMarks = Math.max(0, (section.totalMarks || 0) - (question.marks || 0));
      }
      exam.totalQuestions = Math.max(0, exam.totalQuestions - 1);
      exam.totalMarks     = Math.max(0, exam.totalMarks - (question.marks || 0));
      await exam.save();
    }

    res.json({ success: true, message: 'Question deleted' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

export default router;
