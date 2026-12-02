# Hi!Town Branded Supabase Auth Email Templates (`HT-M11.2`)

Ready-to-apply, lightweight, single-column inline-CSS HTML email templates for Supabase Auth project `fgbjokhxdhbrcdlxeuhw`.

## Brand & Asset Standards

- **Logo URL:** `https://hitown-pwa.brianchu1986.workers.dev/images/logo.png` (`324×108` PNG, displayed at `132×44`, `alt="Hi!Town"`)
- **Tagline:** `Shop Local. Live Local.`
- **Palette:** `#FF6500` (primary orange CTA & accent bar), `#003D2B` (deep green headings & footer), `#FFC400` (yellow badge accent), `#FFF7E8` (warm cream canvas), `#FFFFFF` (card surface)
- **Compatibility:** Single-column `560px` max-width table layout with inline CSS, hidden preheader text, bulletproof button cell, plain-text fallback URL, and zero tracking pixels or link-rewriting traps.

## Template & Subject Mapping (`Supabase Dashboard → Authentication → Emails`)

| Supabase Dashboard Template | Subject Line | HTML File | Placeholders Preserved |
|---|---|---|---|
| **Magic Link** | `Sign in to Hi!Town` | `magic-link.html` | `{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .Email }}`, `{{ .SiteURL }}` |
| **Reauthentication** *(OTP / Verification Code)* | `Your Hi!Town verification code` | `otp-verification.html` | `{{ .Token }}`, `{{ .Email }}`, `{{ .SiteURL }}` |
| **Confirm signup** | `Confirm your Hi!Town account` | `confirm-signup.html` | `{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .Email }}`, `{{ .SiteURL }}` |
| **Invite user** | `You're invited to Hi!Town` | `invite-user.html` | `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .SiteURL }}` |
| **Reset Password** | `Reset your Hi!Town password` | `reset-password.html` | `{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .Email }}`, `{{ .SiteURL }}` |
| **Change Email Address** | `Confirm your new Hi!Town email` | `change-email.html` | `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .SiteURL }}` |

> **OTP-only sign-in note:** Supabase's **Magic Link** slot powers both click-to-sign-in (`{{ .ConfirmationURL }}`) and 6-digit OTP (`{{ .Token }}`). `magic-link.html` includes both the primary sign-in CTA and the fallback one-time code box. If Hi!Town ever switches exclusively to 6-digit code login without links, `otp-verification.html` can also be pasted directly into the Magic Link slot.

## How to Apply to Supabase (`fgbjokhxdhbrcdlxeuhw`)

### Option A — Automated Apply (Recommended, via Supabase Management API)

1. Verify templates locally with a dry run:
   ```bash
   node scripts/apply-supabase-auth-emails.mjs --dry-run
   ```
2. Export a Supabase Personal Access Token (`sbp_...`) and push all 6 subjects & templates atomically:
   ```powershell
   $env:SUPABASE_ACCESS_TOKEN="sbp_your_token_here"
   node scripts/apply-supabase-auth-emails.mjs --apply
   ```

### Option B — Manual Copy-Paste in Supabase Dashboard

1. Open **Supabase Dashboard → Project `fgbjokhxdhbrcdlxeuhw` → Authentication → Emails**.
2. For each of the 6 templates in the table above:
   - Paste the exact **Subject Line** into **Subject heading**.
   - Paste the full contents of the corresponding `.html` file into **Message (Body)**.
   - Click **Save**.

## Sender Identity & Custom SMTP Configuration

Supabase's built-in default mailer sends from a generic `noreply@mail.app.supabase.io` address and enforces strict low sending rate limits (typically 2–4 emails/hour). For production branding and inbox trust, configure **Custom SMTP** in **Supabase Dashboard → Project Settings → Authentication → SMTP Settings**:

- **Enable Custom SMTP:** `ON`
- **Sender name:** `Hi!Town` *(or `Hi!Town Accounts`)*
- **Sender email:** `no-reply@hitown.my` *(or `accounts@mail.hitown.my` on your verified sending domain)*
- **SMTP Provider:** Resend, Postmark, AWS SES, or Cloudflare-routed transactional SMTP provider
- **Disable click/link tracking** in your SMTP provider for transactional auth emails so `{{ .ConfirmationURL }}` is never rewritten (prevents PKCE/token failures and phishing warnings).
- **Required DNS Authentication Records** on the sending domain:
  - **SPF (`TXT`):** Authorize your SMTP provider (e.g., `v=spf1 include:_spf.yourprovider.com ~all`)
  - **DKIM (`CNAME` / `TXT`):** Enable 2048-bit DKIM signing from your SMTP provider
  - **DMARC (`TXT` on `_dmarc.<domain>`):** Start with `v=DMARC1; p=quarantine; rua=mailto:dmarc@<domain>; adkim=s; aspf=s` (advance to `p=reject` once verified)

## Security & Callback Preservation Checklist

- Confirm **Site URL** remains `https://hitown-pwa.brianchu1986.workers.dev`
- Confirm **Redirect URLs** include `https://hitown-pwa.brianchu1986.workers.dev/auth/callback`
- Keep **Anonymous Sign-Ins** disabled (`false`) and **Cloudflare Turnstile CAPTCHA** protection enabled
- Never remove the leading dot or alter casing on Supabase Go placeholders (`{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .SiteURL }}`)
