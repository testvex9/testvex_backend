/**
 * ONE-TIME migration: drop the stale unique email_1 index on the colleges collection.
 * Run this ONCE after deploying the updated College.js model:
 *
 *   node backend/fix-college-index.js
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI || 'mongodb://localhost:27017/exammaster';

async function run() {
  console.log('Connecting to MongoDB:', MONGO_URI.replace(/:\/\/.*@/, '://***@'));
  await mongoose.connect(MONGO_URI);

  const db = mongoose.connection.db;
  const collection = db.collection('colleges');

  // List existing indexes
  const indexes = await collection.indexes();
  console.log('Current indexes on colleges:', indexes.map(i => i.name));

  // Drop the email_1 index if it exists
  const hasEmailIndex = indexes.some(i => i.name === 'email_1');
  if (hasEmailIndex) {
    await collection.dropIndex('email_1');
    console.log('✅ Dropped stale email_1 index from colleges collection.');
  } else {
    console.log('ℹ️  email_1 index not found — nothing to drop.');
  }

  await mongoose.disconnect();
  console.log('Done. You can now create colleges without duplicate-email errors.');
}

run().catch(err => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
