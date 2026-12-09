import "server-only";
import { Resend } from "resend";

type Email = { to: string; subject: string; text: string; html?: string };

let client: Resend | null = null;

/**
 * Transactional email. With no RESEND_API_KEY (local development) messages are
 * printed to the server console instead of being sent.
 */
export async function sendEmail(email: Email): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("RESEND_API_KEY is required in production");
    }
    console.info(`\n──── [dev email] ────\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n─────────────────────\n`);
    return;
  }
  // No default sender: the address must be on a domain verified with Resend.
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is required when RESEND_API_KEY is set");
  client ??= new Resend(apiKey);
  const { error } = await client.emails.send({
    from,
    to: email.to,
    subject: email.subject,
    text: email.text,
    html: email.html,
  });
  if (error) throw new Error(`Email delivery failed: ${error.message}`);
}
