/**
 * Faida Conversation Agent (Claude)
 * ──────────────────────────────────────────────────────────
 * One Claude tool-use loop per user turn. Tools work on a per-turn
 * context; the caller commits it to the session afterwards.
 *
 * Enabled with FAIDA_AGENT=claude and ANTHROPIC_API_KEY. When off, the
 * bot keeps using the older AI chat in src/lib/ai.js.
 */

const Anthropic = require("@anthropic-ai/sdk");
const { TOOLS, PROGRAMME_TOOLS, runTool } = require("./tools");
const { SYSTEM_PROMPT, buildStateMessage } = require("./prompt");
const { sanitizeReply } = require("../lib/ai");
const { logger } = require("../lib/logger");
const { createAnthropicClient } = require("../lib/anthropic-client");

// Sonnet 5.5: best tone and honesty in the October 2026 model comparison, ~$0.01/reply
const DEFAULT_MODEL = "claude-sonnet-5-5";
// What each model accepts. Unlisted models get neither (plain request).
// Haiku 5.5 has no server-side refusal fallback; refusals are still handled below.
const MODEL_FEATURES = {
  "claude-haiku-5-5": { effort: true, fallbacks: false },
  "claude-sonnet-5-5": { effort: true, fallbacks: true },
  "claude-opus-5-5": { effort: true, fallbacks: true },
  "claude-opus-5": { effort: true, fallbacks: true },
  "claude-fable-5-1": { effort: true, fallbacks: true },
};
const MAX_ROUNDS = 6;
const MAX_HISTORY = 12;

let clientOverride = null;
// Set if the API rejects mid-conversation system messages; state then rides in the user turn
let inlineState = false;

function isAgentEnabled() {
  return process.env.FAIDA_AGENT === "claude" && (!!process.env.ANTHROPIC_API_KEY || !!clientOverride);
}

function getClient() {
  return clientOverride || createAnthropicClient();
}

/** Tests inject a fake client here. */
function setClientForTests(client) {
  clientOverride = client;
}

function getModel() {
  return process.env.FAIDA_AGENT_MODEL || DEFAULT_MODEL;
}

/**
 * Removes PINs and passwords before a message reaches the model or history
 * ("my M-Pesa PIN is 1234" → "my M-Pesa PIN is [removed]").
 */
function redactSecrets(text) {
  if (!/\b(pin|password|passcode|nenosiri)\b/i.test(text)) return text;
  return text.replace(/\b\d{4,8}\b/g, "[removed]");
}

/** Builds the message list for the first request of a turn. */
function buildMessages(history, userText, state) {
  const past = history.map((m) => ({ role: m.role, content: m.content }));
  if (inlineState) {
    return [...past, { role: "user", content: `${userText}\n\n<faida_state>\n${state}\n</faida_state>` }];
  }
  // Mid-conversation system message: operator authority, and it sits after
  // the cached prefix so the system prompt and history stay cached
  return [...past, { role: "user", content: userText }, { role: "system", content: state }];
}

async function callModel(client, model, messages, tools = TOOLS) {
  const features = MODEL_FEATURES[model] || {};
  return client.beta.messages.create({
    model,
    max_tokens: 16000,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    tools,
    tool_choice: { type: "auto" },
    messages,
    // Medium effort: better at reading mixed-language answers and multi-step requests.
    // Set explicitly — Haiku 5.5 and Opus 5.5 default to medium.
    ...(features.effort ? { output_config: { effort: "medium" } } : {}),
    // On a safety decline, re-run on Anthropic's recommended fallback model
    ...(features.fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
  });
}

/**
 * Runs one agent turn.
 *
 * @param {object} session  current session (not modified)
 * @param {string} userText the user's message
 * @param {object} opts     { formatResults(matches, lang), note, mode, engagement }
 *                          note: context for this turn
 *                          mode: "full" (default) or "programme" (only the person's programmes)
 *                          engagement: from lib/engagement.js loadEngagement, or null
 * @returns {Promise<{ reply: string, ctx: object }>}
 */
async function runAgentTurn(session, rawUserText, opts = {}) {
  const userText = redactSecrets(rawUserText);
  const client = getClient();
  const model = getModel();
  const history = (session.aiHistory || []).slice(-MAX_HISTORY);
  const mode = opts.mode === "programme" ? "programme" : "full";
  const ctx = {
    mode,
    engagement: opts.engagement || null,
    language: session.language || opts.engagement?.lang || "en",
    profile: { ...(session.profile || {}) },
    profileComplete: !!session.profileComplete,
    lastMatches: session.lastMatches || [],
    remindersOptIn: !!session.remindersOptIn,
    actions: [],
    presentedText: null,
    found: null,
    formatResults: opts.formatResults,
  };

  const state = buildStateMessage(session, { note: opts.note, mode, engagement: ctx.engagement, language: ctx.language });
  const tools = mode === "programme" ? PROGRAMME_TOOLS : TOOLS;
  let messages = buildMessages(history, userText, state);
  const toolsUsed = [];
  let nudged = false;
  let text = "";
  let usage = { input: 0, output: 0, cacheRead: 0 };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let response;
    try {
      response = await callModel(client, model, messages, tools);
    } catch (err) {
      // Fall back to inlining the state if mid-conversation system messages are rejected
      if (!inlineState && err instanceof Anthropic.BadRequestError && /system/i.test(err.message)) {
        logger.warn({ event: "agent_inline_state", err: err.message }, "Falling back to inline state");
        inlineState = true;
        messages = buildMessages(history, userText, state);
        round--;
        continue;
      }
      throw err;
    }

    usage.input += response.usage?.input_tokens || 0;
    usage.output += response.usage?.output_tokens || 0;
    usage.cacheRead += response.usage?.cache_read_input_tokens || 0;

    if (response.stop_reason === "refusal") {
      // MENU belongs to Faida's own service; programme-only people don't have it
      const menu = mode === "full";
      text = ctx.language === "sw"
        ? `Samahani, siwezi kusaidia na hilo.${menu ? " Andika *MENU* kuona unachoweza kufanya." : ""}`
        : `Sorry, I can't help with that.${menu ? " Type *MENU* to see what I can do." : ""}`;
      break;
    }

    const toolUses = response.content.filter((b) => b.type === "tool_use");
    // Only run tools on a complete tool_use turn — a max_tokens stop can carry a partial call
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      text = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      // Occasionally the model finishes after its tools with no words for the
      // user. Ask once for the reply rather than sending a generic error.
      const silent = !text && !ctx.presentedText && ctx.actions.length === 0;
      if (silent && toolsUsed.length > 0 && !nudged && round < MAX_ROUNDS - 1) {
        nudged = true;
        messages.push({ role: "assistant", content: response.content });
        messages.push({ role: "user", content: "[Faida system] Now write your WhatsApp reply to the user." });
        continue;
      }
      break;
    }

    // Keep the assistant turn exactly as returned (thinking + tool_use blocks)
    messages.push({ role: "assistant", content: response.content });
    const results = [];
    for (const call of toolUses) {
      const { content, isError } = await runTool(ctx, call.name, call.input);
      toolsUsed.push(call.name);
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content,
        ...(isError ? { is_error: true } : {}),
      });
    }
    // All results for one assistant turn go back in a single user message
    messages.push({ role: "user", content: results });
  }

  if (!text && !ctx.presentedText && ctx.actions.length === 0) {
    text = ctx.language === "sw"
      ? "Samahani, sikuelewa vizuri. Unaweza kueleza tena?"
      : "Sorry, I didn't quite get that. Could you say it another way?";
  }

  const reply = text ? sanitizeReply(text) : "";
  ctx.history = [
    ...history,
    { role: "user", content: userText },
    { role: "assistant", content: reply || "(showed a list)" },
  ].slice(-MAX_HISTORY);

  logger.info(
    { event: "agent_turn", model, mode, tools: toolsUsed, ...usage, inlineState },
    "Agent turn complete"
  );
  return { reply, ctx };
}

module.exports = { runAgentTurn, isAgentEnabled, setClientForTests };
