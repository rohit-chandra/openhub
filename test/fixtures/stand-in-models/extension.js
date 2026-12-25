/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
// A chat model for VS Code's language model API, the way GitHub Copilot offers its models. It keeps
// what it was sent, and calls a tool when the message says so: `[[tool:NAME {json}]]`.
const vscode = require('vscode');

exports.activate = (context) => {
  const requests = [];
  if (!vscode.lm.registerLanguageModelChatProvider) return { requests, offered: false };
  const text = (parts) => parts.map((p) => (typeof p?.value === 'string' ? p.value : Array.isArray(p?.content) ? text(p.content) : p?.input ? JSON.stringify(p.input) : '')).join('');
  context.subscriptions.push(
    vscode.lm.registerLanguageModelChatProvider('openhub-tests', {
      provideLanguageModelChatInformation: async () => [{ id: 'stand-in', name: 'Stand-in', family: 'stand-in', version: '1', maxInputTokens: 100000, maxOutputTokens: 8000, capabilities: { toolCalling: true, imageInput: false } }],
      provideLanguageModelChatResponse: async (_model, messages, options, progress) => {
        const last = messages.at(-1);
        requests.push({ text: messages.map((m) => text(m.content)).join('\n'), tools: (options.tools ?? []).map((t) => t.name) });
        const result = last.content.find((p) => p instanceof vscode.LanguageModelToolResultPart);
        const call = !result && /\[\[tool:(\S+) (\{.*?\})\]\]/s.exec(text(last.content));
        if (call) return progress.report(new vscode.LanguageModelToolCallPart(`call_${requests.length}`, call[1], JSON.parse(call[2])));
        progress.report(new vscode.LanguageModelTextPart(result ? `The tool said: ${text(result.content)}` : 'Understood.'));
      },
      provideTokenCount: async (_model, t) => Math.ceil((typeof t === 'string' ? t : text(t.content)).length / 4),
    }),
  );
  return { requests, offered: true };
};
