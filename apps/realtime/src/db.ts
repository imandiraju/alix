import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Teacher } from './models/Teacher.js';
import { LEGACY_ADMIN_EMAIL, PLATFORM_ADMIN_EMAIL } from './services/mailer.js';

export let lastDbError: string | null = null;

export async function seedPlatformAdmin() {
  try {
    const adminEmail = PLATFORM_ADMIN_EMAIL;
    let existing = await Teacher.findOne({ email: adminEmail });

    // Seamless migration: if legacy alixadmin@gmail.com exists and new rkalixadmin@gmail.com does not,
    // upgrade the admin email in-place so all quizzes, rosters, and sessions stay intact.
    if (!existing && adminEmail !== LEGACY_ADMIN_EMAIL) {
      const legacyAdmin = await Teacher.findOne({ email: LEGACY_ADMIN_EMAIL });
      if (legacyAdmin) {
        legacyAdmin.email = adminEmail;
        legacyAdmin.role = 'admin';
        legacyAdmin.aiEnabled = true;
        await legacyAdmin.save();
        existing = legacyAdmin;
        console.log(`[ALIX DB] 👑 Migrated Platform Admin account: ${LEGACY_ADMIN_EMAIL} -> ${adminEmail}`);
      }
    }

    if (!existing) {
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash('Ialix@123', salt);
      const admin = new Teacher({
        name: 'Platform Administrator',
        email: adminEmail,
        passwordHash,
        institution: 'RKGlobal EdTech Headquarters',
        department: 'Executive Governance',
        subjects: ['System Administration'],
        role: 'admin',
        aiEnabled: true,
      });
      await admin.save();
      console.log(`[ALIX DB] 👑 Platform Admin account initialized: ${adminEmail}`);
    } else {
      let needsSave = false;
      if (existing.role !== 'admin') {
        existing.role = 'admin';
        needsSave = true;
      }
      if (!existing.aiEnabled) {
        existing.aiEnabled = true;
        needsSave = true;
      }
      const isMatch = await bcrypt.compare('Ialix@123', existing.passwordHash);
      if (!isMatch) {
        const salt = await bcrypt.genSalt(10);
        existing.passwordHash = await bcrypt.hash('Ialix@123', salt);
        needsSave = true;
      }
      if (needsSave) {
        await existing.save();
        console.log(`[ALIX DB] 👑 Platform Admin account verified: ${adminEmail} (role: admin)`);
      }
    }
  } catch (err: any) {
    console.warn('[ALIX DB] Seed admin warning:', err.message);
  }
}

export async function connectDatabase(): Promise<boolean> {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    lastDbError = 'No MONGODB_URI found in environment variables.';
    console.warn('[ALIX DB] ' + lastDbError);
    return false;
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: true,
    });
    lastDbError = null;
    console.log('[ALIX DB] 🍃 Successfully connected to MongoDB Atlas Cloud Cluster');

    // Seed and ensure Platform Admin account exists
    await seedPlatformAdmin();
    return true;
  } catch (err: any) {
    lastDbError = err.message || 'Unknown MongoDB connection error';
    console.error('[ALIX DB] ⚠️ MongoDB connection error:', lastDbError);
    return false;
  }
}

mongoose.connection.on('disconnected', () => {
  console.log('[ALIX DB] Disconnected from MongoDB. Attempting reconnection...');
  setTimeout(() => {
    connectDatabase();
  }, 10000);
});

mongoose.connection.on('error', (err) => {
  lastDbError = err.message;
  console.error('[ALIX DB] Runtime MongoDB error:', err.message);
});
