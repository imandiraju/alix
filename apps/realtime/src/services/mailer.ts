export const PLATFORM_ADMIN_EMAIL = (process.env.PLATFORM_ADMIN_EMAIL || 'rkalixadmin@gmail.com')
  .toLowerCase()
  .trim();

export const LEGACY_ADMIN_EMAIL = 'alixadmin@gmail.com';

const APP_BASE_URL = (process.env.FRONTEND_URL || 'https://rk-alix.vercel.app').replace(/\/+$/, '');

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapAlixEmailLayout(title: string, badge: string, contentHtml: string): string {
  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:24px 12px;background-color:#F4F3FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F2937;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
      <tr>
        <td style="background:linear-gradient(135deg,#46178F 0%,#2E0D63 100%);padding:24px 28px;color:#FFFFFF;">
          <div style="font-size:24px;font-weight:900;letter-spacing:-0.5px;line-height:1;">
            ALIX<span style="color:#00D2D3;">!</span>
          </div>
          <div style="font-size:10px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#DDD6FE;margin-top:4px;">
            Active Learning Platform
          </div>
          <div style="display:inline-block;margin-top:14px;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.14);font-size:11px;font-weight:700;color:#67E8F9;letter-spacing:0.4px;">
            ${escapeHtml(badge)}
          </div>
          <h1 style="margin:10px 0 0;font-size:20px;font-weight:800;color:#FFFFFF;line-height:1.3;">
            ${escapeHtml(title)}
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          ${contentHtml}
        </td>
      </tr>
      <tr>
        <td style="padding:18px 28px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;font-size:12px;color:#6B7280;">
          <strong>ALIX</strong> &bull; Active Learning Platform &bull; RKGlobal EdTech
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendOtpEmail(email: string, otp: string, name?: string): Promise<boolean> {
  const scriptUrl = process.env.GOOGLE_APPSCRIPT_URL;
  const recipientName = name?.trim() || 'Educator';
  const subject = `Your ALIX Verification Code: ${otp}`;
  const message = `Hello ${recipientName},\n\nUse the 6-digit confirmation code below to verify your email and access ALIX:\n\n${otp}\n\nThis code expires in 10 minutes.\n\nALIX • Active Learning Platform • RKGlobal EdTech`;

  const htmlBody = wrapAlixEmailLayout(
    'Email Verification Code',
    'SECURITY VERIFICATION',
    `
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hello <strong>${escapeHtml(recipientName)}</strong>,</p>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#4B5563;">
        Use the 6-digit confirmation code below to verify your email and access your ALIX instructor portal:
      </p>
      <div style="margin:20px 0;padding:18px 20px;border-radius:12px;background:#F5F3FF;border:1.5px solid #DDD6FE;text-align:center;">
        <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;font-weight:900;letter-spacing:8px;color:#46178F;">
          ${escapeHtml(otp)}
        </span>
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#6B7280;text-align:center;">
        This code expires in <strong>10 minutes</strong>. If you did not request this code, you can safely ignore this email.
      </p>
    `
  );

  if (scriptUrl) {
    try {
      const response = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'otp',
          email: email.trim(),
          otp,
          name: recipientName,
          subject,
          message,
          htmlBody,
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
 * Dispatches a professionally formatted AI License Activation Request notification
 * to the Platform Admin (rkalixadmin@gmail.com).
 */
export async function sendAiAccessRequestEmail(params: AiAccessRequestEmailParams): Promise<boolean> {
  const scriptUrl = process.env.GOOGLE_APPSCRIPT_URL;
  const { facultyName, facultyEmail, institution, department, note } = params;
  const adminPortalUrl = `${APP_BASE_URL}/admin`;
  const cleanInstitution = institution?.trim() || 'Academic Institution';
  const cleanDepartment = department?.trim() || 'Academic Department';
  const cleanNote = note?.trim() || '';

  const subject = `ALIX AI License Request — ${facultyName} (${facultyEmail})`;
  const message = [
    `Hello Platform Administrator,`,
    ``,
    `A faculty member has requested Enterprise AI Quiz Studio access on ALIX:`,
    `• Name: ${facultyName}`,
    `• Email: ${facultyEmail}`,
    `• Institution: ${cleanInstitution}`,
    `• Department: ${cleanDepartment}`,
    ...(cleanNote ? [`• Note: ${cleanNote}`] : []),
    ``,
    `Review and approve in 1 click: ${adminPortalUrl}`,
    ``,
    `ALIX • Active Learning Platform • RKGlobal EdTech`,
  ].join('\n');

  const htmlBody = wrapAlixEmailLayout(
    'New AI Quiz Studio License Request',
    'AI ACCESS REQUEST',
    `
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hello <strong>Platform Admin</strong>,</p>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4B5563;">
        A faculty member has requested <strong>ALIX AI Quiz Studio</strong> activation for their educator account.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden;margin-bottom:20px;">
        <tr>
          <td style="padding:10px 14px;font-size:12px;font-weight:700;color:#6B7280;border-bottom:1px solid #E5E7EB;width:36%;">FACULTY NAME</td>
          <td style="padding:10px 14px;font-size:14px;font-weight:700;color:#111827;border-bottom:1px solid #E5E7EB;">${escapeHtml(facultyName)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:12px;font-weight:700;color:#6B7280;border-bottom:1px solid #E5E7EB;">EMAIL ADDRESS</td>
          <td style="padding:10px 14px;font-size:14px;color:#46178F;font-weight:600;border-bottom:1px solid #E5E7EB;">${escapeHtml(facultyEmail)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:12px;font-weight:700;color:#6B7280;border-bottom:1px solid #E5E7EB;">INSTITUTION</td>
          <td style="padding:10px 14px;font-size:14px;color:#1F2937;border-bottom:1px solid #E5E7EB;">${escapeHtml(cleanInstitution)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:12px;font-weight:700;color:#6B7280;${cleanNote ? 'border-bottom:1px solid #E5E7EB;' : ''}">DEPARTMENT</td>
          <td style="padding:10px 14px;font-size:14px;color:#1F2937;${cleanNote ? 'border-bottom:1px solid #E5E7EB;' : ''}">${escapeHtml(cleanDepartment)}</td>
        </tr>
        ${
          cleanNote
            ? `<tr>
          <td style="padding:10px 14px;font-size:12px;font-weight:700;color:#6B7280;">REQUEST NOTE</td>
          <td style="padding:10px 14px;font-size:14px;color:#1F2937;">${escapeHtml(cleanNote)}</td>
        </tr>`
            : ''
        }
      </table>
      <div style="text-align:center;margin:24px 0 8px;">
        <a href="${escapeHtml(adminPortalUrl)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#46178F;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;">
          Review &amp; Approve in Admin Portal &rarr;
        </a>
      </div>
      <p style="margin:14px 0 0;font-size:12px;color:#6B7280;text-align:center;">
        Sign in to <a href="${escapeHtml(adminPortalUrl)}" style="color:#46178F;text-decoration:underline;">${escapeHtml(adminPortalUrl)}</a> as ${escapeHtml(PLATFORM_ADMIN_EMAIL)} to approve or dismiss this request.
      </p>
    `
  );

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
          htmlBody,
          facultyName,
          facultyEmail,
          institution: cleanInstitution,
          department: cleanDepartment,
          note: cleanNote,
          adminPortalUrl,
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
    console.log(`[ALIX Mailer] (Dev Mode) Would email ${PLATFORM_ADMIN_EMAIL}: ${subject}`);
    return true;
  }
}

/**
 * Notifies the faculty member when the Platform Admin approves their AI License.
 */
export async function sendAiLicenseApprovedEmail(facultyEmail: string, facultyName: string): Promise<boolean> {
  const scriptUrl = process.env.GOOGLE_APPSCRIPT_URL;
  const recipientName = facultyName?.trim() || 'Educator';
  const createUrl = `${APP_BASE_URL}/create`;
  const subject = 'Your ALIX AI Quiz Studio License is Now Active!';
  const message = [
    `Hello ${recipientName},`,
    ``,
    `Great news! Your ALIX AI Quiz Studio license has been approved by the Platform Administrator (${PLATFORM_ADMIN_EMAIL}).`,
    `You can now generate quizzes from lecture PDFs, Word docs, slides, or topics directly in Creator Studio:`,
    createUrl,
    ``,
    `ALIX • Active Learning Platform • RKGlobal EdTech`,
  ].join('\n');

  const htmlBody = wrapAlixEmailLayout(
    'AI Quiz Studio License Activated!',
    'LICENSE APPROVED',
    `
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hello <strong>${escapeHtml(recipientName)}</strong>,</p>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4B5563;">
        Great news! Your <strong>ALIX AI Quiz Studio</strong> license has been approved by the Platform Administrator.
      </p>
      <div style="padding:16px 18px;border-radius:12px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;font-size:13px;line-height:1.6;margin-bottom:22px;">
        <strong>What you can do now:</strong> Upload lecture PDFs, PowerPoint slides, Word docs, or enter any topic to generate grounded quizzes, cognitive traps, and concept flashcards in seconds.
      </div>
      <div style="text-align:center;margin:20px 0 8px;">
        <a href="${escapeHtml(createUrl)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#46178F;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;">
          Open ALIX Creator Studio &rarr;
        </a>
      </div>
    `
  );

  if (!scriptUrl) {
    console.log(`[ALIX Mailer] (Dev Mode) Would notify ${facultyEmail}: ${subject}`);
    return true;
  }

  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'ai_license_approved',
        email: facultyEmail.trim(),
        name: recipientName,
        subject,
        message,
        htmlBody,
        createUrl,
        timestamp: new Date().toISOString(),
      }),
    });
    return response.ok;
  } catch (err: any) {
    console.warn('[ALIX Mailer] Error sending AI approval notification:', err.message);
    return false;
  }
}
