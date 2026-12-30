import mongoose, { Document, Schema } from 'mongoose';

export type AiRequestStatus = 'none' | 'pending' | 'approved' | 'declined';

export interface ITeacher extends Document {
  name: string;
  email: string;
  passwordHash: string;
  institution: string;
  department: string;
  subjects: string[];
  role: 'teacher' | 'admin';
  aiEnabled: boolean;
  aiRequestStatus: AiRequestStatus;
  aiRequestedAt?: Date | null;
  aiRequestNote?: string;
  failedLoginAttempts: number;
  lockUntil?: Date | null;
  lastFailedLoginAt?: Date | null;
  createdAt: Date;
}

const TeacherSchema = new Schema<ITeacher>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    institution: { type: String, default: 'Academic Institution' },
    department: { type: String, default: 'Academic Department' },
    subjects: { type: [String], default: [] },
    role: { type: String, enum: ['teacher', 'admin'], default: 'teacher' },
    aiEnabled: { type: Boolean, default: false },
    aiRequestStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'declined'],
      default: 'none',
    },
    aiRequestedAt: { type: Date, default: null },
    aiRequestNote: { type: String, default: '', trim: true },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    lastFailedLoginAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const Teacher = mongoose.models.Teacher || mongoose.model<ITeacher>('Teacher', TeacherSchema);
