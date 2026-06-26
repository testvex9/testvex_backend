import dotenv from 'dotenv';
import connectDB from './config/database.js';
import User from './models/User.js';

dotenv.config();

const seed = async () => {
  await connectDB();
  
  const exists = await User.findOne({ email: 'admin@exammaster.com' });
  if (exists) {
    console.log('✅ Admin already exists:', exists.email);
    process.exit(0);
  }

  await User.create({
    name: 'Admin',
    email: 'admin@exammaster.com',
    password: 'admin123456',
    role: 'admin',
  });

  console.log('✅ Admin user created: admin@exammaster.com / admin123456');
  process.exit(0);
};

seed().catch(err => { console.error(err); process.exit(1); });
