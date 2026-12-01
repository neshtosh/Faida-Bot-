/**
 * Faida AI Assistant — OpenAI or Anthropic
 * ──────────────────────────────────────────────────────────
 * Powers conversational Q&A for users. Responses are grounded in
 * the benefits database, live verified opportunities, and the
 * user's session profile. Never invents unverified programmes.
 */

require("dotenv").config();

const { getBenefits } = require("./benefits-store");
const { getCachedOpportunitiesAsBenefits } = require("./opportunities");
const { isVerifiedUrl } = require("./sources");
const { logger } = require("./logger");
const { OPENAI_TOOLS, ANTHROPIC_TOOLS, executeAiTool } = require("./ai-tools");
const { createAnthropicClient } = require("./anthropic-client");

const MAX_HISTORY = 8;
const MAX_REPLY_CHARS = 3800;
const MAX_TOOL_ROUNDS = 4;

/**
 * Returns the configured AI provider: "openai", "anthropic", or null.
 */
function getAiProvider() {
  const configured = (process.env.AI_PROVIDER || "").toLowerCase();
  if (configured === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (configured === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";

  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
}

/**
 * Returns true if an AI API key is configured.
 */
function isAiAvailable() {
  return !!getAiProvider();
}

/**
 * Builds context about the user and available programmes.
 */
function buildSystemPrompt(session) {
  const lang = session.language === "sw" ? "Swahili" : "English";
  const profile = session.profile || {};
  const matches = (session.lastMatches || []).slice(0, 5);
  const live = getCachedOpportunitiesAsBenefits().slice(0, 5);

  const matchSummary =
    matches.length > 0
      ? matches
          .map((m) => `- ${m.benefit.name} (${m.benefit.link}) score:${m.score}`)
          .join("\n")
      : "None yet — user may not have completed the questionnaire.";

  const liveSummary =
    live.length > 0
      ? live.map((o) => `- ${o.name} (${o.link}) [${o.sourceName}]`).join("\n")
      : "No live feed items cached yet.";

  return (
    `You are Faida, a WhatsApp assistant helping Kenyans find government grants, NGO support, and verified benefits.\n\n` +
    `RULES:\n` +
    `- Reply in ${lang}.\n` +
    `- Only recommend programmes from the context below OR clearly marked verified live opportunities.\n` +
    `- NEVER invent grants, links, or phone numbers.\n` +
    `- If unsure, say so and tell the user to type MENU or visit an official .go.ke site.\n` +
    `- Keep answers concise for WhatsApp (under 600 words).\n` +
    `- Cite official links when mentioning a specific programme.\n` +
    `- Faida is free and confidential.\n\n` +
    `FORM TOOLS (you have access via tools):\n` +
    `- search_verified_catalog: find grants/benefits/opportunities\n` +
    `- fetch_verified_page: read a verified application page\n` +
    `- start_form_assistance: begin guided form filling for a verified URL\n` +
    `- User commands: FORM <url>, PDF (export), SUBMIT (partner sites only)\n` +
    `- Users can type naturally after completing their profile — no CHAT keyword needed.\n\n` +
    `USER PROFILE:\n${JSON.stringify(profile, null, 2)}\n\n` +
    `USER'S LAST MATCHES:\n${matchSummary}\n\n` +
    `VERIFIED LIVE OPPORTUNITIES (from official RSS feeds):\n${liveSummary}\n\n` +
    `STATIC BENEFITS COUNT: ${getBenefits().length} programmes in database.\n` +
    `User can type MENU to exit chat, OPPORTUNITIES for latest verified listings, RESULTS for their matches.`
  );
}

/**
 * Trims conversation history to the last N turns.
 */
function trimHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY);
}

/**
 * Calls OpenAI with tool support (search, fetch, form assist).
 */
async function chatWithOpenAI(session, userMessage, history) {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const system = buildSystemPrompt(session);

  let messages = [
    { role: "system", content: system },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: userMessage },
  ];

  let startWebFormUrl = null;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        messages,
        tools: OPENAI_TOOLS,
        tool_choice: "auto",
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`OpenAI API error ${response.status}: ${errBody.slice(0, 200)}`);
    }

    const data = await response.json();
    const choice = data.choices?.[0]?.message;
    if (!choice) {
      return { text: "Sorry, I couldn't generate a response. Type MENU to continue.", startWebFormUrl };
    }

    if (choice.tool_calls?.length) {
      messages.push({
        role: "assistant",
        content: choice.content || null,
        tool_calls: choice.tool_calls,
      });

      for (const call of choice.tool_calls) {
        let args = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch (_) {}

        const result = await executeAiTool(call.function.name, args);
        if (call.function.name === "start_form_assistance" && isVerifiedUrl(args.url)) {
          startWebFormUrl = args.url;
        }

        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: result,
        });
      }
      continue;
    }

    return {
      text:
        choice.content?.trim() || "Sorry, I couldn't generate a response. Type MENU to continue.",
      startWebFormUrl,
    };
  }

  return {
    text: "I need a bit more time for that search. Try FORM followed by a verified link, or type OPPORTUNITIES.",
    startWebFormUrl,
  };
}

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";

// What each model accepts; an unlisted (older) ANTHROPIC_MODEL gets neither.
// Haiku 5.5 has no server-side refusal fallback.
const ANTHROPIC_MODEL_FEATURES = {
  "claude-haiku-5-5": { effort: true, fallbacks: false },
  "claude-sonnet-5-5": { effort: true, fallbacks: true },
  "claude-opus-5-5": { effort: true, fallbacks: true },
  "claude-opus-5": { effort: true, fallbacks: true },
  "claude-fable-5-1": { effort: true, fallbacks: true },
};

const FALLBACK_TEXT = "Sorry, I couldn't generate a response. Type MENU to continue.";

/**
 * Calls the Anthropic Messages API with the same verified-source tools as
 * the OpenAI path (search, fetch, form assist), looping up to MAX_TOOL_ROUNDS.
 */
async function chatWithAnthropic(session, userMessage, history) {
  const client = createAnthropicClient();
  const model = process.env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL;
  const features = ANTHROPIC_MODEL_FEATURES[model] || {};

  // Within a turn the assistant content (incl. thinking blocks) is appended
  // unchanged; across WhatsApp turns only the text history is kept.
  const messages = [
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: userMessage },
  ];

  let startWebFormUrl = null;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      system: buildSystemPrompt(session),
      tools: ANTHROPIC_TOOLS,
      messages,
      // Medium effort, same as the agent
      ...(features.effort ? { output_config: { effort: "medium" } } : {}),
      // On a safety decline, re-run on Anthropic's recommended fallback model
      ...(features.fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
    });

    if (response.stop_reason === "refusal") {
      return {
        text: "Sorry, I can't help with that. Type MENU to see your options.",
        startWebFormUrl,
      };
    }

    const toolUses = response.content.filter((b) => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      const text = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { text: text || FALLBACK_TEXT, startWebFormUrl };
    }

    messages.push({ role: "assistant", content: response.content });

    const toolResults = [];
    for (const call of toolUses) {
      const args = call.input || {};
      let content;
      let isError = false;
      try {
        content = await executeAiTool(call.name, args);
      } catch (err) {
        content = JSON.stringify({ error: err.message });
        isError = true;
      }
      if (call.name === "start_form_assistance" && isVerifiedUrl(args.url)) {
        startWebFormUrl = args.url;
      }
      toolResults.push({
        type: "tool_result",
        tool_use_id: call.id,
        content,
        ...(isError ? { is_error: true } : {}),
      });
    }
    // All results for one assistant turn go back in a single user message
    messages.push({ role: "user", content: toolResults });
  }

  return {
    text: "I need a bit more time for that search. Try FORM followed by a verified link, or type OPPORTUNITIES.",
    startWebFormUrl,
  };
}

/**
 * Sends a user message to the configured AI provider and returns the reply.
 */
async function chatWithFaida(session, userMessage) {
  const provider = getAiProvider();
  if (!provider) {
    throw new Error("AI not configured");
  }

  const history = trimHistory(session.aiHistory || []);
  let reply;
  let startWebFormUrl = null;

  const result =
    provider === "openai"
      ? await chatWithOpenAI(session, userMessage, history)
      : await chatWithAnthropic(session, userMessage, history);
  reply = result.text;
  startWebFormUrl = result.startWebFormUrl;

  const safeReply = sanitizeReply(reply);

  const newHistory = trimHistory([
    ...history,
    { role: "user", content: userMessage },
    { role: "assistant", content: safeReply },
  ]);

  logger.info({ event: "ai_chat_reply", provider, chars: safeReply.length }, "AI reply sent");

  return { reply: safeReply, history: newHistory, startWebFormUrl: startWebFormUrl || null };
}

/**
 * Removes suspicious unverified URLs from AI output.
 */
function sanitizeReply(text) {
  let result = text;

  const urlRegex = /https?:\/\/[^\s)>\]]+/gi;
  const urls = text.match(urlRegex) || [];

  for (const url of urls) {
    if (!isVerifiedUrl(url.replace(/[.,;]+$/, ""))) {
      result = result.replace(url, "[link removed — unverified source]");
    }
  }

  if (result.length > MAX_REPLY_CHARS) {
    result = result.slice(0, MAX_REPLY_CHARS - 20) + "\n\n_(message trimmed)_";
  }

  return result;
}

module.exports = { isAiAvailable, getAiProvider, chatWithFaida, buildSystemPrompt, sanitizeReply };
