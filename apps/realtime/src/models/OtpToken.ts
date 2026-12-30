import mongoose, { Document, Schema } from 'mongoose';

export interface IOtpToken extends Document {
  email: string;
  code: string;
  purpose: 'login' | 'register';
  attempts: number;
  createdAt: Date;
}

const OtpTokenSchema = new Schema<IOtpToken>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    code: { type: String, required: true, trim: true },
    purpose: { type: String, enum: ['login', 'register'], default: 'login', required: true },
    attempts: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now, expires: 600 }, // Automatically deleted by MongoDB after 10 mins (600s)
  },
  { timestamps: false }
);

OtpTokenSchema.index({ email: 1, purpose: 1 });

export const OtpToken = mongoose.models.OtpToken || mongoose.model<IOtpToken>('OtpToken', OtpTokenSchema);
