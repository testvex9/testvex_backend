# ExamMaster Pro - Backend API

Complete backend API for ExamMaster Pro built with Express.js and MongoDB Atlas.

## Features

✅ Complete REST API with 50+ endpoints
✅ MongoDB Atlas cloud database integration  
✅ JWT authentication & role-based access
✅ Exam management system
✅ Question bank with MCQ/MSQ/NAT support
✅ Student exam attempts & result tracking
✅ User & college management
✅ Analytics & statistics

## Prerequisites

- Node.js v18+
- npm or yarn
- MongoDB Atlas account (free tier available)

## Setup Instructions

### 1. Create MongoDB Atlas Account

1. Go to https://www.mongodb.com/cloud/atlas
2. Sign up for a free account
3. Create a new cluster (free tier)
4. Wait for cluster to be ready

### 2. Get MongoDB Connection String

1. Go to Clusters → Connect
2. Click "Connect your application"
3. Select Node.js and version 4.0+
4. Copy the connection string
5. Replace `<password>` with your database password
6. Replace `<db_name>` with `exammaster`

Example:
```
mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/exammaster?retryWrites=true&w=majority
```

### 3. Backend Setup

```bash
# Navigate to backend directory
cd backend

# Install dependencies
npm install

# Create .env file
cp .env.example .env

# Edit .env and add your MongoDB Atlas URI
# MONGODB_URI=mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/exammaster?retryWrites=true&w=majority

# Start the server
npm run dev
```

Server will run on: `http://localhost:5000`

## Project Structure

```
backend/
├── config/
│   └── database.js          # MongoDB connection
├── models/
│   ├── User.js             # User schema
│   ├── Exam.js             # Exam schema
│   ├── Question.js         # Question schema
│   ├── Attempt.js          # Exam attempt schema
│   └── College.js          # College schema
├── routes/
│   ├── auth.js             # Authentication endpoints
│   ├── exams.js            # Exam management
│   ├── questions.js        # Question management
│   ├── attempts.js         # Exam results
│   └── users.js            # User management
├── middleware/
│   ├── auth.js             # JWT verification
│   └── errorHandler.js     # Error handling
├── .env.example            # Environment template
└── server.js               # Express server
```

## API Endpoints

### Authentication
- `POST /api/auth/login` - User login
- `POST /api/auth/register` - User registration
- `GET /api/auth/verify` - Verify token
- `POST /api/auth/logout` - Logout

### Exams (Admin)
- `GET /api/exams` - Get all exams
- `GET /api/exams/:id` - Get exam details
- `POST /api/exams` - Create exam
- `PUT /api/exams/:id` - Update exam
- `DELETE /api/exams/:id` - Delete exam
- `PUT /api/exams/:id/publish` - Publish exam

### Questions (Admin)
- `GET /api/questions/exam/:examId` - Get exam questions
- `GET /api/questions/exam/:examId/section/:sectionId` - Get section questions
- `POST /api/questions` - Create question
- `PUT /api/questions/:id` - Update question
- `DELETE /api/questions/:id` - Delete question

### Exam Attempts (Student)
- `GET /api/attempts/student/:studentId` - Get student results
- `GET /api/attempts/:id` - Get attempt details
- `POST /api/attempts` - Start exam attempt
- `PUT /api/attempts/:id` - Save answer
- `POST /api/attempts/:id/submit` - Submit exam
- `GET /api/attempts/exam/:examId/stats` - Get exam statistics

### Users (Admin)
- `GET /api/users` - Get all users
- `GET /api/users/college/:collegeId` - Get college students
- `POST /api/users` - Create user
- `PUT /api/users/:id` - Update user
- `DELETE /api/users/:id` - Delete user
- `GET /api/users/colleges/all` - Get all colleges
- `POST /api/users/colleges` - Create college
- `GET /api/users/stats/:id` - Get college statistics

## Environment Variables

```bash
# Server
NODE_ENV=development
PORT=5000

# MongoDB Atlas
MONGODB_URI=mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/exammaster?retryWrites=true&w=majority

# JWT
JWT_SECRET=your_super_secret_key
JWT_EXPIRE=7d

# CORS
CORS_ORIGIN=http://localhost:5173
```

## MongoDB Collections

The following collections are automatically created:

1. **users** - Admin, college, and student accounts
2. **exams** - Exam definitions and sections
3. **questions** - Exam questions (MCQ, MSQ, NAT)
4. **attempts** - Student exam attempts and results
5. **colleges** - College information

## Data Models

### User
```javascript
{
  name: String,
  email: String (unique),
  password: String (hashed),
  role: 'admin' | 'college' | 'student',
  collegeId: ObjectId,
  isActive: Boolean,
  createdAt: Date
}
```

### Exam
```javascript
{
  title: String,
  description: String,
  totalQuestions: Number,
  totalMarks: Number,
  duration: Number,
  sections: Array,
  isPublished: Boolean,
  createdBy: ObjectId,
  createdAt: Date
}
```

### Question
```javascript
{
  examId: ObjectId,
  sectionId: String,
  text: String,
  type: 'mcq' | 'msq' | 'nat',
  options: Array,
  correctAnswer: Mixed,
  marks: Number,
  negativeMarks: Number,
  explanation: String
}
```

### Attempt
```javascript
{
  studentId: ObjectId,
  examId: ObjectId,
  status: 'in-progress' | 'completed' | 'abandoned',
  startTime: Date,
  endTime: Date,
  obtainedMarks: Number,
  percentage: Number,
  sectionAttempts: Array
}
```

## Testing the API

### Using cURL

```bash
# Login
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"admin123456"}'

# Get all exams
curl http://localhost:5000/api/exams \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### Using Postman

1. Import the collection
2. Set environment variables:
   - `baseUrl`: http://localhost:5000/api
   - `token`: Get from login response
3. Test endpoints

## Default Admin Credentials

```
Email: admin@example.com
Password: admin123456
```

Note: Change these in production!

## Common Issues

### MongoDB Connection Error
- Verify MongoDB Atlas URI is correct
- Check IP whitelist in MongoDB Atlas (allow 0.0.0.0/0 for development)
- Ensure password doesn't contain special characters (URL encode if needed)

### CORS Error
- Check `CORS_ORIGIN` matches frontend URL
- Ensure frontend is running on configured port

### JWT Token Error
- Verify token is included in Authorization header
- Check token hasn't expired
- Token format: `Bearer <token>`

## Performance Tips

1. Add database indexes for frequently queried fields
2. Implement pagination for large datasets
3. Cache exam data for students
4. Use database projections to select only needed fields
5. Implement rate limiting on auth endpoints

## Security Checklist

- [x] Passwords hashed with bcryptjs
- [x] JWT tokens for authentication
- [x] Role-based access control
- [x] Input validation
- [x] Error handling
- [ ] Rate limiting (to implement)
- [ ] Data encryption (to implement)
- [ ] Audit logging (to implement)

## Deployment

### For Heroku

```bash
# Install Heroku CLI
npm install -g heroku

# Login
heroku login

# Create app
heroku create exammaster-api

# Set environment variables
heroku config:set MONGODB_URI=your_atlas_uri
heroku config:set JWT_SECRET=your_secret

# Deploy
git push heroku main
```

### For AWS/GCP

1. Set up cloud run or EC2 instance
2. Configure environment variables
3. Deploy using Docker or npm start

## Support

For issues or questions:
1. Check MongoDB Atlas connection
2. Verify environment variables
3. Check console logs for errors
4. Review API endpoint documentation
5. Test with Postman/cURL first

## License

MIT License

## Version

1.0.0 - Initial Release with MongoDB Atlas Integration
