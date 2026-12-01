/**
 * Anthropic client from environment variables, shared by the Claude agent
 * and the older AI chat.
 */

const Anthropic = require("@anthropic-ai/sdk");

function createAnthropicClient() {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
}

module.exports = { createAnthropicClient };
