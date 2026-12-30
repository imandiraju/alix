export const PLATFORM_ADMIN_EMAIL = (process.env.PLATFORM_ADMIN_EMAIL || 'rkalixadmin@gmail.com')
  .toLowerCase()
  .trim();

export const LEGACY_ADMIN_EMAIL = 'alixadmin@gmail.com';

export async function sendOtpEmail(email: string, otp: string, name?: string): Promise<boolean> {
  const scriptUrl = process.env.GOOGLE_APPSCRIPT_URL;

  if (scriptUrl) {
    try {
      const response = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'otp',
          email: email.trim(),
          otp,
          name: name?.trim() || 'Educator',
          timestamp: new Date().toISOString(),
        }),
      });

      if (!response.ok) {
        console.warn(`[ALIX Mailer] Apps Script returned status ${response.status}`);
        return false;
      }
      console.log(`[ALIX Mailer] ✉️ Successfully sent OTP via Google Apps Script to ${email}`);
      return true;
    } catch (err: any) {
      console.error('[ALIX Mailer] Error contacting Google Apps Script Webhook:', err.message);
      return false;
    }
  } else {
    console.log(`[ALIX Mailer] Notice: Set GOOGLE_APPSCRIPT_URL to dispatch live emails to ${email}. (Generated code: ${otp})`);
    return true;
  }
}

export interface AiAccessRequestEmailParams {
  facultyName: string;
  facultyEmail: string;
  institution?: string;
  department?: string;
  note?: string;
}

/**
 * Dispatches an AI License Activation Request notification to the Platform Admin (rkalixadmin@gmail.com).
 * Includes both structured fields and OTP-template-compatible fallback fields so existing Google Apps Script
 * webhooks deliver the full faculty details without requiring script changes.
 */
export async function sendAiAccessRequestEmail(params: AiAccessRequestEmailParams): Promise<boolean> {
  const scriptUrl = process.env.GOOGLE_APPSCRIPT_URL;
  const { facultyName, facultyEmail, institution, department, note } = params;

  const subject = `ALIX AI License Request — ${facultyName} (${facultyEmail})`;
  const summaryLine = `AI ACCESS REQUEST: ${facultyName} (${facultyEmail}) | ${institution || 'Institution N/A'} - ${department || 'Dept N/A'}${note ? ` | Note: ${note}` : ''}`;
  const message = [
    `Hello Platform Administrator,`,
    ``,
    `A faculty member has requested Enterprise AI Quiz Studio access on ALIX:`,
    `• Name: ${facultyName}`,
    `• Email: ${facultyEmail}`,
    `• Institution: ${institution || 'Academic Institution'}`,
    `• Department: ${department || 'Academic Department'}`,
    ...(note ? [`• Note: ${note}`] : []),
    ``,
    `Approve this request in one click from the ALIX Admin Portal (/admin).`,
  ].join('\n');

  if (scriptUrl) {
    try {
      const response = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'ai_license_request',
          email: PLATFORM_ADMIN_EMAIL,
          name: 'Platform Admin',
          subject,
          message,
          // Fallback payload for OTP-only Apps Script templates
          otp: summaryLine,
          facultyName,
          facultyEmail,
          institution: institution || '',
          department: department || '',
          note: note || '',
          timestamp: new Date().toISOString(),
        }),
      });

      if (!response.ok) {
        console.warn(`[ALIX Mailer] Apps Script AI request email returned status ${response.status}`);
        return false;
      }
      console.log(`[ALIX Mailer] ✉️ Sent AI license request for ${facultyEmail} to ${PLATFORM_ADMIN_EMAIL}`);
      return true;
    } catch (err: any) {
      console.error('[ALIX Mailer] Error sending AI license request email:', err.message);
      return false;
    }
  } else {
    console.log(`[ALIX Mailer] (Dev Mode) Would email ${PLATFORM_ADMIN_EMAIL}: ${summaryLine}`);
    return true;
  }
}

/**
 * Optionally notifies the faculty member when the Platform Admin approves their AI License.
 */
export async function sendAiLicenseApprovedEmail(facultyEmail: string, facultyName: string): Promise<boolean> {
  const scriptUrl = process.env.GOOGLE_APPSCRIPT_URL;
  const subject = 'ALIX AI Quiz Studio License Activated!';
  const summaryLine = 'APPROVED: Your ALIX AI Quiz Studio License is now ACTIVE! Refresh ALIX to start generating quizzes.';
  const message = [
    `Hello ${facultyName || 'Educator'},`,
    ``,
    `Great news! Your ALIX AI Quiz Studio license has been approved by the Platform Administrator (${PLATFORM_ADMIN_EMAIL}).`,
    `You can now generate quizzes from lecture PDFs, Word docs, slides, or topics directly in Creator Studio.`,
  ].join('\n');

  if (!scriptUrl) {
    console.log(`[ALIX Mailer] (Dev Mode) Would notify ${facultyEmail}: ${summaryLine}`);
    return true;
  }

  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'ai_license_approved',
        email: facultyEmail.trim(),
        name: facultyName?.trim() || 'Educator',
        subject,
        message,
        otp: summaryLine,
        timestamp: new Date().toISOString(),
      }),
    });
    return response.ok;
  } catch (err: any) {
    console.warn('[ALIX Mailer] Error sending AI approval notification:', err.message);
    return false;
  }
}
