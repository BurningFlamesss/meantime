import nodemailer, { type Transporter } from "nodemailer";
import type { Env } from "./env.js";

/**
 * Transactional mail over SMTP (nodemailer). One transporter per credential
 * pair, reused across sends so the pool and TLS session survive.
 *
 * Without SMTP_USER/SMTP_PASS the mailer runs in "console" mode: the action
 * link is printed so local development works without a mail provider. The
 * recipient address is never logged in either mode (PII), and neither is the
 * SMTP password. In development, mail to a reserved test domain is printed
 * the same way even when SMTP is configured.
 */
let cachedTransporter: Transporter | null = null;
let cachedKey: string | null = null;

function getTransporter(env: Env): Transporter | null {
  if (!env.SMTP_USER || !env.SMTP_PASS) return null;
  const key = `${env.SMTP_HOST}:${env.SMTP_PORT}:${env.SMTP_SECURE}:${env.SMTP_USER}:${env.SMTP_PASS}`;
  if (cachedTransporter && cachedKey === key) return cachedTransporter;
  cachedKey = key;
  cachedTransporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });
  return cachedTransporter;
}

export interface SendResult {
  sent: boolean;
  /** The action link the email carries (verification or reset). */
  actionUrl: string;
  reason?: "smtp_unconfigured" | "reserved_recipient" | "send_failed";
}

/**
 * Domains reserved for documentation and testing (RFC 2606, RFC 6761). Mail
 * to them can never arrive: through a real account it only bounces and costs
 * the sender reputation.
 */
const RESERVED_SUFFIXES = [".test", ".example", ".invalid", ".localhost"];
const RESERVED_DOMAINS = ["example.com", "example.net", "example.org"];

export function isReservedRecipient(address: string): boolean {
  const domain = address.slice(address.lastIndexOf("@") + 1).trim().toLowerCase().replace(/\.$/, "");
  if (!domain) return false;
  if (RESERVED_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return true;
  return RESERVED_SUFFIXES.some((suffix) => domain === suffix.slice(1) || domain.endsWith(suffix));
}

/** Keep the old name working for callers that read `verificationUrl`. */
export interface SendVerificationResult extends SendResult {
  verificationUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface Template {
  subject: string;
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  heading: string;
  paragraphs: string[];
  actionLabel: string;
  actionUrl: string;
  footer: string;
}

/**
 * The product's dark system, rendered for email clients: table layout and
 * inline styles only (Gmail strips <style> in some views), a hairline border,
 * one emerald action, and the raw link as a fallback under the button.
 */
function renderHtml(t: Template): string {
  const url = escapeHtml(t.actionUrl);
  const paragraphs = t.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:14px;line-height:22px;color:#b4b4bf;">${escapeHtml(p)}</p>`,
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${escapeHtml(t.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0c0e;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(t.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0c0e;padding:40px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#141418;border:1px solid #26262c;border-radius:12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<tr><td style="padding:28px 32px 0;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:22px;height:22px;border-radius:6px;background:#10b981;color:#06281c;font-size:12px;font-weight:700;text-align:center;line-height:22px;">m</td>
<td style="padding-left:8px;font-size:14px;font-weight:600;color:#f0f0f4;">MeanTime</td>
</tr></table>
</td></tr>
<tr><td style="padding:28px 32px 8px;">
<h1 style="margin:0 0 14px;font-size:20px;line-height:28px;font-weight:600;color:#f0f0f4;">${escapeHtml(t.heading)}</h1>
${paragraphs}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr>
<td style="border-radius:8px;background:#10b981;">
<a href="${url}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#04120c;text-decoration:none;border-radius:8px;">${escapeHtml(t.actionLabel)}</a>
</td></tr></table>
<p style="margin:0 0 6px;font-size:12px;line-height:18px;color:#7c7c88;">If the button does not open, paste this link into your browser:</p>
<p style="margin:0 0 8px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:17px;word-break:break-all;"><a href="${url}" style="color:#6ee7b7;text-decoration:none;">${url}</a></p>
</td></tr>
<tr><td style="padding:16px 32px 26px;border-top:1px solid #222228;font-size:12px;line-height:18px;color:#6c6c79;">${escapeHtml(t.footer)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function renderText(t: Template): string {
  return [t.heading, "", ...t.paragraphs.flatMap((p) => [p, ""]), `${t.actionLabel}: ${t.actionUrl}`, "", t.footer].join(
    "\n",
  );
}

/** Send one templated email. Never throws: failures are reported in the result. */
async function sendTemplate(env: Env, to: string, template: Template, kind: string): Promise<SendResult> {
  const transporter = getTransporter(env);
  if (!transporter) {
    // A single-use token in a production log is a credential at rest, so the
    // console stand-in is development-only.
    if (env.APP_MODE === "production") {
      console.error(`[MeanTime Mailer] SMTP not configured; ${kind} email not sent.`);
      return { sent: false, actionUrl: template.actionUrl, reason: "smtp_unconfigured" };
    }
    console.info(
      `[MeanTime Mailer] SMTP not configured (SMTP_USER/SMTP_PASS empty). ${kind} link:\n  -> ${template.actionUrl}`,
    );
    return { sent: false, actionUrl: template.actionUrl, reason: "smtp_unconfigured" };
  }
  // Development with real SMTP credentials still signs up test accounts:
  // print their link like console mode rather than bounce mail off the
  // account. Production sends to whatever the user typed.
  if (env.APP_MODE !== "production" && isReservedRecipient(to)) {
    console.info(`[MeanTime Mailer] Test address, not sent. ${kind} link:\n  -> ${template.actionUrl}`);
    return { sent: false, actionUrl: template.actionUrl, reason: "reserved_recipient" };
  }
  try {
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to,
      subject: template.subject,
      text: renderText(template),
      html: renderHtml(template),
    });
    return { sent: true, actionUrl: template.actionUrl };
  } catch (error) {
    // Log the failure class only: no recipient, no credentials.
    const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
    console.error(`[MeanTime Mailer] ${kind} email failed (${code}).`);
    return { sent: false, actionUrl: template.actionUrl, reason: "send_failed" };
  }
}

function webUrl(webOrigin: string, path: string, token: string): string {
  return `${webOrigin.replace(/\/+$/, "")}${path}?token=${encodeURIComponent(token)}`;
}

export async function sendVerificationEmail(params: {
  to: string;
  token: string;
  webOrigin: string;
  env: Env;
}): Promise<SendVerificationResult> {
  const actionUrl = webUrl(params.webOrigin, "/verify-email", params.token);
  const result = await sendTemplate(
    params.env,
    params.to,
    {
      subject: "Confirm your email — MeanTime",
      preheader: "One click to confirm your MeanTime account.",
      heading: "Confirm your email",
      paragraphs: [
        "You created a MeanTime account. Confirm this address so we can reach you about payouts and account security.",
      ],
      actionLabel: "Confirm email",
      actionUrl,
      footer: "This link expires in 24 hours. If you did not create a MeanTime account, ignore this email.",
    },
    "Verification",
  );
  return { ...result, verificationUrl: actionUrl };
}

export async function sendPasswordResetEmail(params: {
  to: string;
  token: string;
  webOrigin: string;
  env: Env;
  ttlMinutes: number;
}): Promise<SendResult> {
  const actionUrl = webUrl(params.webOrigin, "/reset-password", params.token);
  return sendTemplate(
    params.env,
    params.to,
    {
      subject: "Reset your password — MeanTime",
      preheader: "A link to choose a new MeanTime password.",
      heading: "Reset your password",
      paragraphs: [
        "Someone asked to reset the password for this MeanTime account. Choose a new one with the button below.",
        "Resetting signs you out on every device, including the browser extension.",
      ],
      actionLabel: "Choose a new password",
      actionUrl,
      footer: `This link expires in ${params.ttlMinutes} minutes and works once. If you did not ask for it, ignore this email: your password stays the same.`,
    },
    "Password reset",
  );
}

/**
 * An operator alert (the scheduled ledger check). The body carries counts and
 * ledger reference ids only: no member data, no keys.
 */
export async function sendOpsAlertEmail(
  env: Env,
  to: string,
  alert: { subject: string; heading: string; paragraphs: string[] },
): Promise<SendResult> {
  return sendTemplate(
    env,
    to,
    {
      subject: alert.subject,
      preheader: alert.heading,
      heading: alert.heading,
      paragraphs: alert.paragraphs,
      actionLabel: "Open the operator queue",
      actionUrl: `${env.WEB_ORIGIN.replace(/\/+$/, "")}/admin`,
      footer: "You receive this because OPS_ALERT_EMAIL names this address. While the problem lasts it repeats once a day.",
    },
    "Ops alert",
  );
}

/**
 * A security notice to the account owner: two-step sign-in turned on or off,
 * or recovery codes replaced. No token in it, so the link is safe to log in
 * development.
 */
export async function sendSecurityNoticeEmail(
  env: Env,
  to: string,
  notice: { subject: string; heading: string; paragraphs: string[]; path: string },
): Promise<SendResult> {
  return sendTemplate(
    env,
    to,
    {
      subject: notice.subject,
      preheader: notice.heading,
      heading: notice.heading,
      paragraphs: notice.paragraphs,
      actionLabel: "Review security settings",
      actionUrl: `${env.WEB_ORIGIN.replace(/\/+$/, "")}${notice.path}`,
      footer: "If this was not you, reset your password now and contact support. MeanTime never asks for your codes.",
    },
    "Security notice",
  );
}
