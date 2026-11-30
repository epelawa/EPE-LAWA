"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { formAdminClient, formRateAllowance, formRateMessage } from "../../lib/form-server";
import { verifyTurnstile } from "../../lib/turnstile";
import { deliverResendMessage, emailShell, outgoingMailConfig } from "../../lib/auth-mail-hook";
import { CONTACT_EMAIL } from "../../lib/site-identity";
import { accessToken, addTicketMessage, newReference, sendTicketEmail, tokenHash, TICKET_COLUMNS, type TicketRow } from "../../lib/support/tickets";

export type EnquiryState = { status: "idle" | "success" | "error"; message: string; ticket?: string; acknowledgement?: "accepted" | "unavailable" };
const value = (f: FormData, n: string) => typeof f.get(n) === "string" ? (f.get(n) as string).trim() : "";

const KIND_META: Record<string, { category: string; label: string; subject: (name: string) => string; ack: string }> = {
  contact: { category: "general", label: "contact message", subject: (name) => `Contact message from ${name}`, ack: "Thank you for contacting EPE LAWA. Our team will get back to you soon." },
  advertising: { category: "advertising", label: "advertising request", subject: (name) => `Advertising enquiry from ${name}`, ack: "Thank you for your interest in advertising with EPE LAWA. Our advertising team reviews every request and will get back to you soon." },
  correction: { category: "news", label: "correction request", subject: (name) => `Correction request from ${name}`, ack: "Thank you for your correction request. Our editorial team reviews every correction and will update the record if it is verified." },
  support: { category: "other", label: "support request", subject: (name) => `Support request from ${name}`, ack: "Thank you for contacting EPE LAWA support. Our team will get back to you soon." },
};

export async function submitEnquiry(_prev: EnquiryState, form: FormData): Promise<EnquiryState> {
  if (process.env.ENQUIRY_INTAKE_ENABLED !== "true") return { status: "error", message: "Enquiries are temporarily unavailable." };
  const kind = value(form,"kind"), name = value(form,"name"), email = value(form,"email").toLowerCase(), message = value(form,"message");
  if (value(form,"website")) return { status:"success", message:"Thank you. Your enquiry has been submitted." };
  if ((await verifyTurnstile(form, "enquiry")) === "fail") return { status: "error", message: "Verification failed. Complete the human-verification box and send again." };
  if (!["contact","advertising","correction","support"].includes(kind) || name.length < 2 || name.length > 100 || /[\x00-\x1f\x7f]/.test(name) || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || message.length < 10 || message.length > 5000 || message.includes("\0")) return { status:"error", message:"Please complete all fields with a valid email and a message of 10 to 5,000 characters." };
  const whatsapp = value(form,"whatsapp"), phone = value(form,"phone");
  const phonePattern = /^\+?[0-9][0-9 ()-]{6,23}$/;
  if (kind === "advertising" && (!phonePattern.test(whatsapp) || (phone && !phonePattern.test(phone)) || message.length > 4900)) return {status:"error", message:"Please enter a valid WhatsApp number and alternative phone number."};
  const meta = KIND_META[kind];
  const storedMessage = kind === "advertising" ? `WhatsApp: ${whatsapp}\n${phone ? `Alternative phone: ${phone}\n` : ""}\n${message}` : message;
  try {
    if (!(await formRateAllowance("enquiry", 5))) return { status: "error", message: await formRateMessage() };
    const db = formAdminClient();
    const subject = meta.subject(name).slice(0, 160);
    let ticket: TicketRow | null = null;
    for (let attempt = 0; attempt < 4 && !ticket; attempt += 1) {
      const id = randomUUID();
      const reference = newReference();
      const { data, error } = await db.from("support_tickets").insert({
        id,
        reference,
        access_hash: tokenHash(accessToken(id)),
        requester_name: name,
        requester_email: email,
        category: meta.category,
        subject,
      }).select(TICKET_COLUMNS).maybeSingle();
      if (!error && data) ticket = data as TicketRow;
      else if (error && error.code !== "23505") break;
    }
    if (!ticket) return { status:"error", message:"We couldn't accept your request just now. Nothing was saved — please try again in a few minutes." };
    const saved = await addTicketMessage(db, ticket.id, "customer", storedMessage);
    if (!saved) {
      await db.from("support_tickets").delete().eq("id", ticket.id);
      return { status:"error", message:"We couldn't save your message. Nothing was kept — please try again." };
    }
    await sendTicketEmail(ticket, "created", `${meta.ack}\n\nYour ticket number is ${ticket.reference}. You can follow the conversation and reply from your private ticket page at any time.`, `${ticket.id}/created`);
    try {
      const config = outgoingMailConfig(process.env);
      await deliverResendMessage({
          to: CONTACT_EMAIL,
          subject: `New ${meta.label} ${ticket.reference} — staff desk`,
          text: `A new ${meta.label} is waiting. Open Admin → Support tickets to pick it up.`,
          html: emailShell("New support ticket", `<p style="margin:0;line-height:1.6">A new <strong>${meta.label}</strong> is waiting in <strong>Admin → Support tickets</strong>.</p>`, "Routed to the support desk automatically."),
          idempotencyKey: `enquiry/${ticket.id}`,
        }, config);
    } catch { console.error("Support notification delivery unavailable; check the staff desk."); }
    let acknowledgementStatus: "accepted" | "unavailable" = "unavailable";
    try {
      const config = outgoingMailConfig(process.env);
      await deliverResendMessage({
        to: email,
        subject: `Your EPE LAWA ticket ${ticket.reference}`,
        text: `${meta.ack} Your ticket number is ${ticket.reference}. Please keep it for reference.`,
        html: emailShell("Your ticket is confirmed", `<p style="margin:0;line-height:1.6">${meta.ack} Your ticket number is <strong>${ticket.reference}</strong>. Please keep it for reference.</p>`, "Routed to the right team automatically."),
        idempotencyKey: `enquiry-ack/${ticket.id}`,
      }, config);
      acknowledgementStatus = "accepted";
    } catch { console.error("Enquiry acknowledgement delivery unavailable."); }
    revalidatePath("/support");
    return { status:"success", message:`Your ${meta.label} has been received. Your ticket number is ${ticket.reference}. Please keep it for reference. Our team will get back to you soon.`, ticket: ticket.reference, acknowledgement: acknowledgementStatus };
  } catch { return { status:"error", message:"We couldn't accept your enquiry. Please try again later." }; }
}
