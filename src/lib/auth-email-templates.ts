// ============================================================================
// Hi!Town Branded Supabase Authentication Email Templates (HT-M11.2)
// Pure single-column, inline-CSS HTML email templates for Gmail mobile & desktop.
// Preserves all Supabase Go template placeholders with exact casing and leading dot.
// ============================================================================

export type AuthEmailTemplateId =
  | "magic_link"
  | "otp_verification"
  | "confirm_signup"
  | "invite_user"
  | "reset_password"
  | "change_email";

export interface AuthEmailTemplateSpec {
  id: AuthEmailTemplateId;
  fileName: string;
  supabaseDashboardLabel: string;
  supabaseSubjectKey: string;
  supabaseTemplateKey: string;
  subject: string;
  preheader: string;
  badgeLabel: string;
  heading: string;
  introHtml: string;
  ctaLabel?: string;
  ctaHrefPlaceholder?: string;
  codeLabel?: string;
  codePlaceholder?: string;
  fallbackLinkLabel?: string;
  fallbackLinkPlaceholder?: string;
  securityNoteHtml: string;
  requiredPlaceholders: readonly string[];
}

export const HITOWN_EMAIL_BRAND = {
  name: "Hi!Town",
  recommendedSenderName: "Hi!Town",
  alternateSenderName: "Hi!Town Accounts",
  tagline: "Shop Local. Live Local.",
  siteUrl: "https://hitown-pwa.brianchu1986.workers.dev",
  logoUrl: "https://hitown-pwa.brianchu1986.workers.dev/images/logo.png",
  logoWidth: 132,
  logoHeight: 44,
  colors: {
    primaryOrange: "#FF6500",
    deepGreen: "#003D2B",
    yellowAccent: "#FFC400",
    warmCream: "#FFF7E8",
    surfaceWhite: "#FFFFFF",
    softMint: "#E8F3EC",
    bodyText: "#202520",
    mutedText: "#556070",
    borderLight: "#E6DEC8",
  },
} as const;

export const AUTH_EMAIL_TEMPLATE_SPECS: readonly AuthEmailTemplateSpec[] = [
  {
    id: "magic_link",
    fileName: "magic-link.html",
    supabaseDashboardLabel: "Magic Link",
    supabaseSubjectKey: "mailer_subjects_magic_link",
    supabaseTemplateKey: "mailer_templates_magic_link_content",
    subject: "Sign in to Hi!Town",
    preheader: "Use your one-time sign-in link to access your Hi!Town account.",
    badgeLabel: "SIGN-IN LINK",
    heading: "Sign in to Hi!Town",
    introHtml:
      "We received a request to sign in to <strong>Hi!Town</strong> using <strong>{{ .Email }}</strong>. Tap the button below to sign in securely with a single click.",
    ctaLabel: "Sign in to Hi!Town",
    ctaHrefPlaceholder: "{{ .ConfirmationURL }}",
    codeLabel: "Or enter this one-time verification code:",
    codePlaceholder: "{{ .Token }}",
    fallbackLinkLabel: "Button not working? Copy and paste this sign-in link into your browser:",
    fallbackLinkPlaceholder: "{{ .ConfirmationURL }}",
    securityNoteHtml:
      "You received this email because someone requested a sign-in link for <strong>{{ .Email }}</strong> on Hi!Town. This link and code expire shortly and can only be used once. If you didn&#8217;t request this, you can safely ignore this email.",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "otp_verification",
    fileName: "otp-verification.html",
    supabaseDashboardLabel: "Reauthentication (OTP / Verification Code)",
    supabaseSubjectKey: "mailer_subjects_reauthentication",
    supabaseTemplateKey: "mailer_templates_reauthentication_content",
    subject: "Your Hi!Town verification code",
    preheader: "Enter your one-time Hi!Town verification code to confirm it's you.",
    badgeLabel: "VERIFICATION CODE",
    heading: "Your Hi!Town verification code",
    introHtml:
      "Use the one-time verification code below to confirm your identity for <strong>{{ .Email }}</strong> on <strong>Hi!Town</strong>.",
    codeLabel: "One-time verification code",
    codePlaceholder: "{{ .Token }}",
    securityNoteHtml:
      "You received this email because a verification code was requested for <strong>{{ .Email }}</strong> on Hi!Town. Never share this code with anyone. If you didn&#8217;t request this code, you can safely ignore this email.",
    requiredPlaceholders: ["{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "confirm_signup",
    fileName: "confirm-signup.html",
    supabaseDashboardLabel: "Confirm signup",
    supabaseSubjectKey: "mailer_subjects_confirmation",
    supabaseTemplateKey: "mailer_templates_confirmation_content",
    subject: "Confirm your Hi!Town account",
    preheader: "Confirm your email address to activate your Hi!Town account.",
    badgeLabel: "CONFIRM ACCOUNT",
    heading: "Confirm your Hi!Town account",
    introHtml:
      "Welcome to <strong>Hi!Town</strong>! Please confirm that <strong>{{ .Email }}</strong> is your email address to activate your account, sync your favourites, and unlock Explorer XP across Malaysia.",
    ctaLabel: "Confirm My Account",
    ctaHrefPlaceholder: "{{ .ConfirmationURL }}",
    codeLabel: "Or enter this confirmation code if prompted:",
    codePlaceholder: "{{ .Token }}",
    fallbackLinkLabel: "Button not working? Copy and paste this confirmation link into your browser:",
    fallbackLinkPlaceholder: "{{ .ConfirmationURL }}",
    securityNoteHtml:
      "You received this email because a new Hi!Town account was created with <strong>{{ .Email }}</strong>. If you didn&#8217;t sign up for Hi!Town, you can safely ignore this email and no account will be activated.",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "invite_user",
    fileName: "invite-user.html",
    supabaseDashboardLabel: "Invite user",
    supabaseSubjectKey: "mailer_subjects_invite",
    supabaseTemplateKey: "mailer_templates_invite_content",
    subject: "You're invited to Hi!Town",
    preheader: "Accept your invitation to join Hi!Town and discover local shops.",
    badgeLabel: "ACCOUNT INVITATION",
    heading: "You&#8217;re invited to Hi!Town",
    introHtml:
      "You&#8217;ve been invited to create a <strong>Hi!Town</strong> account for <strong>{{ .Email }}</strong>. Accept your invitation below to get started discovering trusted local shops and neighbourhood favourites.",
    ctaLabel: "Accept Invitation",
    ctaHrefPlaceholder: "{{ .ConfirmationURL }}",
    fallbackLinkLabel: "Button not working? Copy and paste this invitation link into your browser:",
    fallbackLinkPlaceholder: "{{ .ConfirmationURL }}",
    securityNoteHtml:
      "You received this email because an invitation was sent to <strong>{{ .Email }}</strong> for Hi!Town. If you weren&#8217;t expecting an invitation, you can safely ignore this email.",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "reset_password",
    fileName: "reset-password.html",
    supabaseDashboardLabel: "Reset Password",
    supabaseSubjectKey: "mailer_subjects_recovery",
    supabaseTemplateKey: "mailer_templates_recovery_content",
    subject: "Reset your Hi!Town password",
    preheader: "Follow this secure link to choose a new Hi!Town password.",
    badgeLabel: "PASSWORD RESET",
    heading: "Reset your Hi!Town password",
    introHtml:
      "We received a request to reset the password for your <strong>Hi!Town</strong> account (<strong>{{ .Email }}</strong>). Click the button below to choose a new password.",
    ctaLabel: "Reset Password",
    ctaHrefPlaceholder: "{{ .ConfirmationURL }}",
    codeLabel: "Or enter this recovery code if prompted:",
    codePlaceholder: "{{ .Token }}",
    fallbackLinkLabel: "Button not working? Copy and paste this password reset link into your browser:",
    fallbackLinkPlaceholder: "{{ .ConfirmationURL }}",
    securityNoteHtml:
      "You received this email because a password reset was requested for <strong>{{ .Email }}</strong> on Hi!Town. If you didn&#8217;t request a password reset, you can safely ignore this email &#8212; your current password will stay unchanged.",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Token }}", "{{ .Email }}", "{{ .SiteURL }}"],
  },
  {
    id: "change_email",
    fileName: "change-email.html",
    supabaseDashboardLabel: "Change Email Address",
    supabaseSubjectKey: "mailer_subjects_email_change",
    supabaseTemplateKey: "mailer_templates_email_change_content",
    subject: "Confirm your new Hi!Town email",
    preheader: "Confirm updating your Hi!Town account email address.",
    badgeLabel: "EMAIL UPDATE",
    heading: "Confirm your new Hi!Town email",
    introHtml:
      "We received a request to update the email address on your <strong>Hi!Town</strong> account from <strong>{{ .Email }}</strong> to <strong>{{ .NewEmail }}</strong>. Tap the button below to confirm this change.",
    ctaLabel: "Confirm Email Change",
    ctaHrefPlaceholder: "{{ .ConfirmationURL }}",
    fallbackLinkLabel: "Button not working? Copy and paste this confirmation link into your browser:",
    fallbackLinkPlaceholder: "{{ .ConfirmationURL }}",
    securityNoteHtml:
      "You received this email because an email address change was requested for your Hi!Town account. If you didn&#8217;t request this update, you can safely ignore this email &#8212; your account email will remain unchanged.",
    requiredPlaceholders: ["{{ .ConfirmationURL }}", "{{ .Email }}", "{{ .NewEmail }}", "{{ .SiteURL }}"],
  },
] as const;

export function buildAuthEmailHtml(spec: AuthEmailTemplateSpec): string {
  const { colors, logoUrl, logoWidth, logoHeight, name, tagline } = HITOWN_EMAIL_BRAND;

  const ctaSection =
    spec.ctaLabel && spec.ctaHrefPlaceholder
      ? `
              <!-- Primary CTA Button -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:24px 0 20px 0;">
                <tr>
                  <td align="left">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td align="center" bgcolor="${colors.primaryOrange}" style="border-radius:12px;background-color:${colors.primaryOrange};">
                          <a href="${spec.ctaHrefPlaceholder}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;line-height:20px;color:#FFFFFF;text-decoration:none;border-radius:12px;">
                            ${spec.ctaLabel}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>`
      : "";

  const codeSection =
    spec.codeLabel && spec.codePlaceholder
      ? `
              <!-- One-Time Verification Code -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:${spec.ctaLabel ? "0 0 20px 0" : "24px 0 20px 0"};background-color:${colors.warmCream};border:1px solid ${colors.borderLight};border-radius:14px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <p style="margin:0 0 8px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;line-height:18px;color:${colors.deepGreen};">
                      ${spec.codeLabel}
                    </p>
                    <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono',monospace;font-size:28px;font-weight:800;letter-spacing:6px;line-height:34px;color:${colors.deepGreen};">
                      ${spec.codePlaceholder}
                    </p>
                  </td>
                </tr>
              </table>`
      : "";

  const fallbackLinkSection =
    spec.fallbackLinkLabel && spec.fallbackLinkPlaceholder
      ? `
              <!-- Fallback Plain Link -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 20px 0;">
                <tr>
                  <td style="padding:14px 16px;background-color:#FAF8F3;border:1px solid ${colors.borderLight};border-radius:12px;">
                    <p style="margin:0 0 6px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:600;line-height:18px;color:${colors.mutedText};">
                      ${spec.fallbackLinkLabel}
                    </p>
                    <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;word-break:break-all;">
                      <a href="${spec.fallbackLinkPlaceholder}" target="_blank" rel="noopener noreferrer" style="color:${colors.primaryOrange};text-decoration:underline;word-break:break-all;">${spec.fallbackLinkPlaceholder}</a>
                    </p>
                  </td>
                </tr>
              </table>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${spec.subject}</title>
</head>
<body style="margin:0;padding:0;background-color:${colors.warmCream};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <!-- Hidden Inbox Preheader -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${colors.warmCream};">
    ${spec.preheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>

  <!-- Outer Canvas -->
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="${colors.warmCream}" style="background-color:${colors.warmCream};">
    <tr>
      <td align="center" style="padding:28px 14px 36px 14px;">
        <!-- Single-Column Card Container -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background-color:${colors.surfaceWhite};border-radius:20px;border:1px solid ${colors.borderLight};overflow:hidden;">
          <!-- Top Brand Accent Bar -->
          <tr>
            <td height="6" bgcolor="${colors.primaryOrange}" style="height:6px;line-height:6px;font-size:0;background-color:${colors.primaryOrange};">&nbsp;</td>
          </tr>

          <!-- Brand Logo & Tagline Header -->
          <tr>
            <td style="padding:26px 28px 18px 28px;border-bottom:1px solid #F1ECE0;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="left" valign="middle">
                    <a href="{{ .SiteURL }}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-block;">
                      <img src="${logoUrl}" alt="${name}" width="${logoWidth}" height="${logoHeight}" style="display:block;border:0;outline:none;text-decoration:none;width:${logoWidth}px;height:${logoHeight}px;" />
                    </a>
                    <p style="margin:6px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;line-height:16px;color:${colors.deepGreen};letter-spacing:0.2px;">
                      ${tagline}
                    </p>
                  </td>
                  <td align="right" valign="top" style="padding-left:12px;">
                    <span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:${colors.yellowAccent};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:10px;font-weight:800;line-height:12px;letter-spacing:0.6px;color:${colors.deepGreen};white-space:nowrap;">
                      ${spec.badgeLabel}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:26px 28px 12px 28px;">
              <h1 style="margin:0 0 12px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:22px;font-weight:800;line-height:28px;color:${colors.deepGreen};">
                ${spec.heading}
              </h1>
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:400;line-height:24px;color:${colors.bodyText};">
                ${spec.introHtml}
              </p>${ctaSection}${codeSection}${fallbackLinkSection}
              <!-- Security Notice -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 0 0;border-top:1px solid #F1ECE0;">
                <tr>
                  <td style="padding:16px 0 8px 0;">
                    <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:19px;color:${colors.mutedText};">
                      ${spec.securityNoteHtml}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Minimal Trust Footer -->
          <tr>
            <td bgcolor="${colors.deepGreen}" style="padding:16px 28px;background-color:${colors.deepGreen};">
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;line-height:18px;color:#FFFFFF;">
                ${name} &middot; <span style="color:${colors.yellowAccent};">${tagline}</span>
              </p>
              <p style="margin:4px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:16px;color:${colors.softMint};">
                This is an automated account security message from ${name}. Visit <a href="{{ .SiteURL }}" target="_blank" rel="noopener noreferrer" style="color:${colors.yellowAccent};text-decoration:underline;">{{ .SiteURL }}</a>.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

export function renderAuthEmailPreview(
  html: string,
  overrides?: {
    confirmationUrl?: string;
    token?: string;
    tokenHash?: string;
    siteUrl?: string;
    email?: string;
    newEmail?: string;
  }
): string {
  const sample = {
    confirmationUrl:
      overrides?.confirmationUrl ??
      `${HITOWN_EMAIL_BRAND.siteUrl}/auth/callback?code=sample_pkce_preview_token`,
    token: overrides?.token ?? "482916",
    tokenHash: overrides?.tokenHash ?? "sample_token_hash_preview",
    siteUrl: overrides?.siteUrl ?? HITOWN_EMAIL_BRAND.siteUrl,
    email: overrides?.email ?? "aina.rahman@example.my",
    newEmail: overrides?.newEmail ?? "aina.new@example.my",
  };

  return html
    .replaceAll("{{ .ConfirmationURL }}", sample.confirmationUrl)
    .replaceAll("{{ .Token }}", sample.token)
    .replaceAll("{{ .TokenHash }}", sample.tokenHash)
    .replaceAll("{{ .SiteURL }}", sample.siteUrl)
    .replaceAll("{{ .Email }}", sample.email)
    .replaceAll("{{ .NewEmail }}", sample.newEmail);
}
