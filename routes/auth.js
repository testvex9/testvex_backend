import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import College from '../models/College.js';
import auth from '../middleware/auth.js';

const router = express.Router();

// collegeId is included so backend routes can use req.user.collegeId directly
const generateToken = (user) => jwt.sign(
  { id: user._id, email: user.email, role: user.role, name: user.name, collegeId: user.collegeId || null },
  process.env.JWT_SECRET || 'your_secret_key',
  { expiresIn: process.env.JWT_EXPIRE || '7d' }
);

// Login — supports email OR regNo as identifier
router.post('/login', async (req, res) => {
  try {
    const { email, regNo, password } = req.body;
    if ((!email && !regNo) || !password)
      return res.status(400).json({ success: false, message: 'Please provide credentials and password' });

    const user = await User.findOne(email ? { email } : { regNo }).select('+password');
    if (!user) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    const isPasswordValid = await user.matchPassword(password);
    if (!isPasswordValid) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    // College access gate for students
    if (user.role === 'student' && user.collegeId) {
      const college = await College.findById(user.collegeId).select('isAccessGranted name');
      if (!college || !college.isAccessGranted) {
        return res.status(403).json({
          success: false,
          message: `Access not yet granted for your college${college ? ` (${college.name})` : ''}. Please contact your administrator.`,
        });
      }
    }

    const token = generateToken(user);
    res.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id:          user._id,
        email:       user.email,
        regNo:       user.regNo,
        name:        user.name,
        role:        user.role,
        collegeId:   user.collegeId,
        collegeName: user.collegeName,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Register
router.post('/register', async (req, res) => {
  try {
    const { name, email, regNo, password, role, collegeId } = req.body;
    if (!name || !email || !password || !role)
      return res.status(400).json({ success: false, message: 'Please provide all required fields' });

    if (await User.findOne({ email }))
      return res.status(409).json({ success: false, message: 'Email already exists' });

    const user = await User.create({
      name, email,
      regNo: role === 'student' ? (regNo || null) : null,
      password, role,
      collegeId: role === 'student' ? collegeId : null,
    });
    const token = generateToken(user);
    res.status(201).json({
      success: true, message: 'Registration successful', token,
      user: { id: user._id, email: user.email, regNo: user.regNo, name: user.name, role: user.role, collegeId: user.collegeId },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Verify token
router.get('/verify', auth, (req, res) => res.status(200).json({ success: true, user: req.user }));

// Logout
router.post('/logout', auth, (req, res) => res.status(200).json({ success: true, message: 'Logged out successfully' }));

export default router;
