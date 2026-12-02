#!/usr/bin/env node
/**
 * HT-M11.2 — Apply Hi!Town Branded Auth Email Templates to Supabase Auth
 *
 * Uses the official Supabase Management API (`PATCH /v1/projects/{ref}/config/auth`)
 * to push all 6 branded Hi!Town authentication email subjects and HTML templates.
 *
 * Security:
 * - Reads `SUPABASE_ACCESS_TOKEN` exclusively from the environment (never logged or saved).
 * - Preserves all Supabase Go template placeholders (`{{ .ConfirmationURL }}`, `{{ .Token }}`,
 *   `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .SiteURL }}`).
 * - Does NOT alter Redirect URLs, Site URL, Turnstile CAPTCHA, or Anonymous Sign-In settings.
 *
 * Usage:
 *   node scripts/apply-supabase-auth-emails.mjs --dry-run
 *   $env:SUPABASE_ACCESS_TOKEN="sbp_..." ; node scripts/apply-supabase-auth-emails.mjs --apply
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "fgbjokhxdhbrcdlxeuhw";
const TEMPLATES_DIR = path.join(process.cwd(), "supabase", "templates", "auth");

const TEMPLATE_MANIFEST = [
  {
    id: "magic_link",
    file: "magic-link.html",
    subjectKey: "mailer_subjects_magic_link",
    contentKey: "mailer_templates_magic_link_content",
    subject: "Sign in to Hi!Town",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "otp_verification",
    file: "otp-verification.html",
    subjectKey: "mailer_subjects_reauthentication",
    contentKey: "mailer_templates_reauthentication_content",
    subject: "Your Hi!Town verification code",
    requiredPlaceholders: ["{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "confirm_signup",
    file: "confirm-signup.html",
    subjectKey: "mailer_subjects_confirmation",
    contentKey: "mailer_templates_confirmation_content",
    subject: "Confirm your Hi!Town account",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "invite_user",
    file: "invite-user.html",
    subjectKey: "mailer_subjects_invite",
    contentKey: "mailer_templates_invite_content",
    subject: "You're invited to Hi!Town",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "reset_password",
    file: "reset-password.html",
    subjectKey: "mailer_subjects_recovery",
    contentKey: "mailer_templates_recovery_content",
    subject: "Reset your Hi!Town password",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "change_email",
    file: "change-email.html",
    subjectKey: "mailer_subjects_email_change",
    contentKey: "mailer_templates_email_change_content",
    subject: "Confirm your new Hi!Town email",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Email }}", "{{ .NewEmail }}", "{{ .SiteURL }}"],
  },
];

const args = new Set(process.argv.slice(2));
const applyMode = args.has("--apply");
const dryRunMode = args.has("--dry-run") || !applyMode;

const payload = {};
const summary = [];

for (const item of TEMPLATE_MANIFEST) {
  const filePath = path.join(TEMPLATES_DIR, item.file);
  if (!fs.existsSync(filePath)) {
    console.error(`Missing template file: ${filePath}`);
    process.exit(1);
  }
  const html = fs.readFileSync(filePath, "utf8");
  for (const placeholder of item.requiredPlaceholders) {
    if (!html.includes(placeholder)) {
      console.error(`Template ${item.file} is missing required placeholder: ${placeholder}`);
      process.exit(1);
    }
  }
  payload[item.subjectKey] = item.subject;
  payload[item.contentKey] = html;
  summary.push({
    id: item.id,
    file: item.file,
    subject: item.subject,
    bytes: Buffer.byteLength(html, "utf8"),
    placeholdersVerified: item.requiredPlaceholders.length,
  });
}

if (dryRunMode) {
  console.log(
    JSON.stringify(
      {
        mode: "dry_run",
        projectRef: PROJECT_REF,
        endpoint: `https://api.supabase.com/v1/projects/${PROJECT_REF}/config/auth`,
        templatesValidated: summary,
      },
      null,
      2
    )
  );
  process.exit(0);
}

const accessToken = process.env.SUPABASE_ACCESS_TOKEN?.trim();
if (!accessToken) {
  console.error(
    "Missing SUPABASE_ACCESS_TOKEN environment variable. Export a Supabase Personal Access Token (sbp_...) or copy-paste the templates via Supabase Dashboard -> Authentication -> Emails."
  );
  process.exit(1);
}

const endpoint = `https://api.supabase.com/v1/projects/${PROJECT_REF}/config/auth`;
const res = await fetch(endpoint, {
  method: "PATCH",
  headers: {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(payload),
});

if (!res.ok) {
  const errorText = await res.text().catch(() => "");
  console.error(`Supabase Management API PATCH failed (${res.status}): ${errorText.slice(0, 400)}`);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      mode: "applied",
      projectRef: PROJECT_REF,
      status: res.status,
      templatesApplied: summary,
    },
    null,
    2
  )
);
