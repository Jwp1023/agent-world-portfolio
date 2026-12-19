import Anthropic from "@anthropic-ai/sdk";
import type { AgentConfig } from "../agents/types";
import type { EngineEvent } from "./claude-code";

/** Model for API runs. Change with API_MODEL in .env.local. */
export function apiModel(): string {
  return process.env.API_MODEL?.trim() || "claude-opus-5-5";
}

/**
 * Runs an agent through the Claude API with ANTHROPIC_API_KEY (billed to
 * your Claude Console credit, not your Claude plan). Used for scheduled
 * automations when a key is set, and as a backup where Claude Code isn't
 * installed. It can search the web but can't touch your Mac or Chrome.
 */
export async function* runWithApi(
  agent: AgentConfig,
  history: { role: "user" | "assistant"; content: string }[],
  extraPrompt?: string,
): AsyncGenerator<EngineEvent> {
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((m) => ({ role: m.role, content: m.content }));
  const effort = agent.effort === "low" || agent.effort === "high" ? agent.effort : "medium";

  // The web search tool runs on Anthropic's side. Long searches can pause the
  // turn; sending the reply back lets Claude carry on.
  for (let round = 0; round < 5; round++) {
    const stream = client.beta.messages.stream({
      model: apiModel(),
      max_tokens: 64000,
      system: `You are "${agent.name}" in Agent World. Role: ${agent.role}\n${agent.instructions}\nYou are running through the Claude API without access to the user's computer, so you can't read or create files. Use web search for anything current.${extraPrompt ? `\n${extraPrompt}` : ""}`,
      messages,
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 6 }],
      output_config: { effort },
      // If Claude declines a request, the API retries it on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });

    for await (const event of stream) {
      if (event.type === "content_block_start" && event.content_block.type === "server_tool_use") {
        yield { type: "tool", id: event.content_block.id, name: event.content_block.name, input: {} };
      } else if (event.type === "content_block_start" && event.content_block.type === "web_search_tool_result") {
        yield { type: "tool_done", id: event.content_block.tool_use_id, ok: Array.isArray(event.content_block.content) };
      } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", text: event.delta.text };
      }
    }
    const message = await stream.finalMessage();
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }
    if (message.stop_reason === "refusal") yield { type: "text", text: "\n\n_Sorry, I can't help with that one._" };
    if (message.stop_reason === "max_tokens") yield { type: "text", text: "\n\n_(My answer got cut off.)_" };
    return;
  }
}

export function apiErrorText(err: unknown): string | null {
  if (err instanceof Anthropic.AuthenticationError) return "The Claude API key was rejected. Check ANTHROPIC_API_KEY in .env.local.";
  if (err instanceof Anthropic.PermissionDeniedError) return `The Claude API refused the request: ${err.message}`;
  if (err instanceof Anthropic.RateLimitError) return "Too many API requests right now. Wait a bit and try again.";
  if (err instanceof Anthropic.APIError) {
    if (/credit balance/i.test(err.message)) return "Your Claude Console credit has run out. Add credit, or remove ANTHROPIC_API_KEY to run automations on your Claude plan.";
    return `Claude API error (${err.status ?? "network"}): ${err.message}`;
  }
  return null;
}
