const { mkdirSync, readFileSync, writeFileSync, existsSync } = require("node:fs");
const path = require("node:path");

const memoryOutbox = [];

function getMailboxFile() {
  const dir = path.resolve(process.cwd(), process.env.MAILBOX_DIR || ".mailbox");
  mkdirSync(dir, { recursive: true });
  return path.join(dir, "outbox.json");
}

function sendMail({ to, subject, text, resetToken, resetUrl }) {
  if (process.env.VERCEL) {
    return fetch(process.env.MAIL_WEBHOOK, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: "Bearer " + process.env.MAIL_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ to, subject, text, resetUrl }),
    }).then(response => {
      if (!response.ok) throw new Error();
    }).catch(() => console.error("Password recovery delivery failed"));
  }
  const entry = {
    id: `mail_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
    to,
    subject,
    text,
    resetToken: resetToken || null,
    resetUrl: resetUrl || null,
    sentAt: new Date().toISOString(),
  };

  memoryOutbox.push(entry);

  try {
    const file = getMailboxFile();
    const existing = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
    existing.push(entry);
    writeFileSync(file, JSON.stringify(existing.slice(-50), null, 2), "utf8");
  } catch {
    // ignore file mailbox write issues in read-only edge cases
  }

  return entry;
}

function getOutbox() {
  return [...memoryOutbox];
}

function clearOutbox() {
  memoryOutbox.length = 0;
  try {
    const file = getMailboxFile();
    if (existsSync(file)) writeFileSync(file, "[]", "utf8");
  } catch {
    // ignore
  }
}

module.exports = { sendMail, getOutbox, clearOutbox };
