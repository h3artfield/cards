import type { Redactor } from "./redact";

/**
 * A public post to the store's Discord announcements channel.
 *
 * The channel is reached through a webhook: it can post to that one channel
 * and can read nothing. The text that goes out is the text a person approved,
 * byte for byte, after every check here has passed on it.
 */

export const DISCORD_POST_MAX_CHARS = 2000;
export const DISCORD_POSTS_PER_DAY = 3;
const SEND_TIMEOUT_MS = 10_000;

/** The webhook's address, or "" when Discord is not connected. Never logged, never sent to a model or a browser. */
export function discordAnnounceWebhook(): string {
  const url = (process.env.DISCORD_ANNOUNCE_WEBHOOK_URL ?? "").trim();
  return isDiscordWebhookUrl(url) ? url : "";
}

/** Only Discord's own webhook addresses, so a bad setting cannot point the server somewhere else. */
export function isDiscordWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname === "discord.com" || parsed.hostname === "discordapp.com") &&
      /^\/api\/webhooks\/\d+\/[\w-]+$/.test(parsed.pathname) &&
      // The address as Discord hands it out: nothing after the token.
      !parsed.search &&
      !parsed.hash &&
      !url.includes("?") &&
      !url.includes("#") &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/** Hosts a post may link to: the store's own sites, from DISCORD_POST_ALLOWED_HOSTS (comma separated). */
export function allowedPostHosts(): string[] {
  return (process.env.DISCORD_POST_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase().replace(/^www\./, ""))
    .filter((host) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host));
}

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>()]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|gg|io|co|shop|store|app|dev|me|tv|ly|xyz|info|biz|us|uk|ca)\b(?:\/[^\s<>()]*)?/gi;

function hostOf(link: string): string {
  try {
    return new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export type PostCheckContext = {
  /** Built from the store's customer and staff lists as they are now. */
  redactor: Redactor;
  allowedHosts: string[];
};

/**
 * Everything wrong with a post's text, in plain sentences. Empty means it may
 * be sent. Run on the draft, and again on the final text at the moment of
 * sending: a person may have edited it, and the customer list may have changed.
 */
export function checkPostText(text: string, ctx: PostCheckContext): string[] {
  const problems: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) return ["The post is empty."];
  if (text.length > DISCORD_POST_MAX_CHARS) {
    problems.push(`It is ${text.length.toLocaleString("en-US")} characters; Discord's limit is ${DISCORD_POST_MAX_CHARS.toLocaleString("en-US")}.`);
  }
  // The same matcher that keeps names from the model. Anything it would remove may not be posted.
  const cleaned = ctx.redactor.redact(text, []);
  // Counted against the text as typed, so a placeholder someone typed is not mistaken for a name that was found.
  const added = (token: string) => cleaned.text.split(token).length > text.split(token).length;
  if (cleaned.refs.length || cleaned.ambiguous.length) problems.push("It names a customer.");
  if (added("[staff member]")) problems.push("It names a staff member.");
  if (added("[email]")) problems.push("It holds an email address.");
  if (added("[phone]")) problems.push("It holds a phone number.");
  if (/\[(customer \d+|a customer|staff member|email|phone)\]/i.test(text)) problems.push("It holds a placeholder where a name was removed.");
  if (/@everyone|@here|<@[!&]?\d+>|<#\d+>/i.test(text)) problems.push("It mentions people or roles. Posts cannot ping anyone.");
  const badLinks = new Set<string>();
  // An email address is reported as one; its domain is not also a link.
  const withoutEmails = text.replace(/[^\s<>()@]+@[^\s<>()@]+/g, " ");
  for (const link of withoutEmails.match(LINK) ?? []) {
    const host = hostOf(link);
    if (!host || !ctx.allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) badLinks.add(host || link);
  }
  if (badLinks.size) problems.push(`It links somewhere other than the store's own sites: ${[...badLinks].slice(0, 3).join(", ")}.`);
  if (/\b(margin|mark-?up|our cost|cost us|we paid|we pay|buy ?list price we|store credit balance)\b/i.test(text)) {
    problems.push("It talks about what the store pays or its margin.");
  }
  if (/```|!\[[^\]]*\]\(|\]\(/.test(text)) problems.push("It uses formatting that hides a link or an image.");
  return problems;
}

export type DiscordSendResult =
  /** Discord accepted it. */
  | { outcome: "ok" }
  /** Discord refused it. Nothing was posted. */
  | { outcome: "failed"; code: string }
  /** No clear answer (a timeout, a dropped connection, a server error). It may or may not have posted. */
  | { outcome: "unknown"; code: string };

export type DiscordSender = (text: string) => Promise<DiscordSendResult>;

/**
 * Sends one post. Mentions are switched off whatever the text says. Nothing
 * Discord replies with is returned or logged: only a short code.
 * It never retries: a post that might have gone out must not go out twice.
 */
export function createDiscordSender(webhookUrl: string, fetcher: typeof fetch = fetch): DiscordSender {
  return async (text) => {
    if (!isDiscordWebhookUrl(webhookUrl)) return { outcome: "failed", code: "not_connected" };
    let response: Response;
    try {
      const target = new URL(webhookUrl);
      target.searchParams.set("wait", "true");
      response = await fetcher(target.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        redirect: "error",
      });
    } catch {
      return { outcome: "unknown", code: "no_answer" };
    }
    if (response.ok) return { outcome: "ok" };
    // 4xx: Discord looked at it and said no, so it did not post. Anything else is not a clear no.
    if (response.status >= 400 && response.status < 500) return { outcome: "failed", code: `discord_${response.status}` };
    return { outcome: "unknown", code: `discord_${response.status}` };
  };
}
