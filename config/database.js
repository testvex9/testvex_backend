import mongoose from 'mongoose';

const connectDB = async () => {
  try {
    const mongoURI = process.env.MONGODB_URI;

    if (!mongoURI) {
      console.error('❌ MONGODB_URI is not set in .env file');
      console.error('   Set it to your MongoDB Atlas connection string or local MongoDB URI');
      process.exit(1);
    }

    // Detect connection type for logging
    const isAtlas = mongoURI.includes('mongodb.net') || mongoURI.includes('+srv');
    const isLocal = mongoURI.includes('localhost') || mongoURI.includes('127.0.0.1');

    console.log('🔗 Connecting to MongoDB...');
    console.log(`📡 Mode: ${isAtlas ? 'Atlas (Cloud)' : isLocal ? 'Local' : 'Remote'}`);

    const options = {
      dbName: process.env.DB_NAME || 'exammaster',
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 15000,
      maxPoolSize: 10,
      minPoolSize: 1,
      // Retry writes for better reliability
      retryWrites: true,
      // Atlas requires TLS
      ...(isAtlas && {
        tls: true,
        tlsAllowInvalidCertificates: false,
      }),
    };

    const conn = await mongoose.connect(mongoURI, options);

    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    console.log(`🗄️  Database: ${conn.connection.name}`);

    // Handle disconnection and auto-reconnect
    mongoose.connection.on('disconnected', () => {
      console.warn('⚠️  MongoDB disconnected — will auto-reconnect...');
    });
    mongoose.connection.on('reconnected', () => {
      console.log('✅ MongoDB reconnected');
    });
    mongoose.connection.on('error', (err) => {
      console.error('❌ MongoDB error:', err.message);
    });

    return conn;
  } catch (error) {
    console.error('❌ MongoDB Connection Error:', error.message);

    // Give a helpful hint for common errors
    if (error.message.includes('ECONNREFUSED')) {
      console.error('');
      console.error('💡 ECONNREFUSED means MongoDB is not running or the URI is wrong.');
      console.error('   Options:');
      console.error('   1. Install & start local MongoDB:  https://www.mongodb.com/try/download/community');
      console.error('   2. Use MongoDB Atlas (free cloud):  https://www.mongodb.com/atlas/database');
      console.error('      Then set MONGODB_URI in backend/.env to your Atlas connection string.');
      console.error('');
      console.error('   Current URI:', process.env.MONGODB_URI || '(not set)');
    }

    if (error.message.includes('Authentication failed')) {
      console.error('💡 Authentication failed — check your Atlas username and password in the URI.');
    }

    if (error.message.includes('IP')) {
      console.error('💡 IP not whitelisted — go to Atlas → Network Access → add your IP or 0.0.0.0/0');
    }

    process.exit(1);
  }
};

export default connectDB;
