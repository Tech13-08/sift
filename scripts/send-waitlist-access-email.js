#!/usr/bin/env node
/**
 * Send "Gmail access granted" mail for waitlist approvals.
 * Usage: node scripts/send-waitlist-access-email.js you@gmail.com
 * Loads SMTP_* / WEB_URL from repo .env (same as auth-service / Resend).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const authLib = path.join(root, 'services/auth-service');
const envPath = path.join(root, '.env');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnvFile(envPath);

// Resolve auth-service modules (branding, nodemailer) from that package.
module.paths.unshift(path.join(authLib, 'node_modules'));

const { sendMail, buildAccessGrantedEmail } = require(path.join(authLib, 'lib/mail.js'));

async function main() {
  const to = String(process.argv[2] || '')
    .trim()
    .toLowerCase();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.error('usage: node scripts/send-waitlist-access-email.js you@gmail.com');
    process.exit(1);
  }

  const mail = buildAccessGrantedEmail({ email: to });
  await sendMail({
    to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachments: mail.attachments
  });
  console.log(`sent access email to ${to}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
