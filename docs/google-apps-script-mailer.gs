/**
 * ALIX — Active Learning Platform (RKGlobal EdTech)
 * Google Apps Script Mailer Webhook (Deploy as Web App -> Anyone)
 *
 * Supports:
 *  - Pre-formatted `htmlBody` + `subject` + `message` sent by ALIX backend (`mailer.ts`)
 *  - Dedicated fallback layouts for `type: 'otp'`, `type: 'ai_license_request'`, and `type: 'ai_license_approved'`
 */

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || '{}');
    var to = (data.email || '').trim();
    if (!to) {
      return jsonResponse({ success: false, error: 'Missing recipient email' });
    }

    var type = data.type || 'otp';
    var name = data.name || 'Educator';
    var subject = data.subject || '';
    var plainBody = data.message || '';
    var htmlBody = data.htmlBody || '';

    // If ALIX backend already supplied a complete branded HTML template, use it directly
    if (!htmlBody) {
      if (type === 'ai_license_request') {
        subject = subject || ('ALIX AI License Request — ' + (data.facultyName || 'Educator'));
        plainBody = plainBody || (
          'New AI Quiz Studio request from ' + (data.facultyName || 'Educator') +
          ' (' + (data.facultyEmail || '') + ')\n' +
          'Institution: ' + (data.institution || '') + '\n' +
          'Department: ' + (data.department || '') + '\n' +
          (data.note ? 'Note: ' + data.note + '\n' : '')
        );
        htmlBody = buildBasicCard(
          'New AI Quiz Studio License Request',
          '<p>Hello <strong>Platform Admin</strong>,</p>' +
          '<p><strong>' + escapeHtml(data.facultyName || 'Educator') + '</strong> (' + escapeHtml(data.facultyEmail || '') + ') requested AI Quiz Studio access.</p>' +
          '<p>Institution: ' + escapeHtml(data.institution || 'N/A') + '<br/>Department: ' + escapeHtml(data.department || 'N/A') + '</p>' +
          (data.note ? '<p>Note: ' + escapeHtml(data.note) + '</p>' : '')
        );
      } else {
        var otp = data.otp || '';
        subject = subject || ('Your ALIX Verification Code: ' + otp);
        plainBody = plainBody || ('Hello ' + name + ',\n\nYour ALIX verification code is: ' + otp + '\n\nThis code expires in 10 minutes.');
        htmlBody = buildBasicCard(
          'Email Verification Code',
          '<p>Hello <strong>' + escapeHtml(name) + '</strong>,</p>' +
          '<p>Use the 6-digit confirmation code below to verify your email and access your ALIX instructor portal:</p>' +
          '<div style="margin:20px 0;padding:18px;border-radius:12px;background:#F5F3FF;border:1px solid #DDD6FE;text-align:center;font-family:monospace;font-size:30px;font-weight:900;letter-spacing:8px;color:#46178F;">' +
          escapeHtml(otp) +
          '</div>' +
          '<p style="font-size:12px;color:#6B7280;text-align:center;">This code expires in 10 minutes.</p>'
        );
      }
    }

    if (!subject) {
      subject = 'ALIX Active Learning Platform Notification';
    }
    if (!plainBody) {
      plainBody = 'Please view this email in an HTML-compatible email client.';
    }

    MailApp.sendEmail({
      to: to,
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody,
      name: 'ALIX Active Learning Platform',
    });

    return jsonResponse({ success: true, type: type, to: to });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err) });
  }
}

function buildBasicCard(title, innerHtml) {
  return (
    '<div style="max-width:560px;margin:0 auto;font-family:Arial,sans-serif;border:1px solid #E5E7EB;border-radius:14px;overflow:hidden;">' +
    '<div style="background:#46178F;color:#FFFFFF;padding:20px 24px;">' +
    '<div style="font-size:22px;font-weight:900;">ALIX<span style="color:#00D2D3;">!</span></div>' +
    '<div style="font-size:16px;font-weight:700;margin-top:8px;">' + escapeHtml(title) + '</div>' +
    '</div>' +
    '<div style="padding:24px;background:#FFFFFF;color:#1F2937;font-size:14px;line-height:1.6;">' + innerHtml + '</div>' +
    '<div style="padding:14px 24px;background:#F9FAFB;text-align:center;font-size:12px;color:#6B7280;">ALIX &bull; Active Learning Platform &bull; RKGlobal EdTech</div>' +
    '</div>'
  );
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
