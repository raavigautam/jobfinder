import type { ModelClient } from "./runtime";

/** Fake SDK client returning canned messages in order; records requests. */
export function fakeClient(
  replies: Array<{
    text: string;
    stop?: string;
    category?: string;
    /** Throw this instead of replying (e.g. an API 400). */
    error?: { status: number; message: string };
  }>,
) {
  const requests: unknown[] = [];
  const client: ModelClient = {
    beta: {
      messages: {
        stream(params) {
          requests.push(params);
          const r = replies.shift();
          if (!r) throw new Error("no more fake replies");
          if (r.error) throw Object.assign(new Error(r.error.message), { status: r.error.status });
          return {
            finalMessage: async () =>
              ({
                id: "msg_1",
                type: "message",
                role: "assistant",
                model: params.model,
                content: [{ type: "text", text: r.text, citations: null }],
                stop_reason: r.stop ?? "end_turn",
                stop_details: r.category
                  ? { type: "refusal", category: r.category, explanation: "" }
                  : null,
                stop_sequence: null,
                usage: {
                  input_tokens: 1000,
                  output_tokens: 500,
                  cache_read_input_tokens: 0,
                  cache_creation_input_tokens: 0,
                },
              }) as never,
          };
        },
      },
    },
  };
  return { client, requests };
}
