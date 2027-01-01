import type { Engine } from '../../../src/core/engine';
import { DirectEngine } from '../../../src/engines/direct/engine';
import { secretKeyFor } from '../../../src/engines/direct/presets';
import { McpManager } from '../../../src/mcp/manager';
import type { ModelRef } from '../../../src/shared/types';
import type { TestContext } from '../../helpers/context';

export interface ExamPlace {
  ctx: TestContext;
  /** An OpenAI-compatible server with the model. Needs no key: the proxy adds it. */
  modelUrl: string;
  model: string;
  /** The MCP server with the task's tools. */
  toolsUrl: string;
}

/**
 * An engine the exam can run with. To add one (a CLI): start it from `open` with the model behind
 * `modelUrl` and the MCP server at `toolsUrl`, both as its own config wants them (the end-to-end
 * tests do this for every CLI), in the home folder that `ctx.env` names.
 */
export interface ExamEngine {
  /** The model as the chat names it. */
  ref(model: string): ModelRef;
  /** Settings that make the engine drop or summarise what is older than `tokens`. */
  smallContext(tokens: number): Record<string, unknown>;
  open(p: ExamPlace): Promise<{ engine: Engine; close(): Promise<void> }>;
}

const direct: ExamEngine = {
  ref: (modelId) => ({ providerId: 'exam', modelId }),
  smallContext: (tokens) => ({ 'direct.maxContextTokens': tokens }),
  async open({ ctx, modelUrl, model, toolsUrl }) {
    ctx.settings.providers = [{ id: 'exam', name: 'Exam', type: 'openai-compatible', baseUrl: modelUrl, models: [model] }];
    await ctx.secrets.set(secretKeyFor('exam'), 'added-by-the-proxy');
    const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({ exam: { url: toolsUrl } }), writeEnabled: async () => undefined });
    const engine = new DirectEngine(ctx, mcp);
    return {
      engine,
      async close() {
        await engine.dispose();
        await mcp.dispose();
      },
    };
  },
};

export const ENGINES = { direct } satisfies Record<string, ExamEngine>;
export type ExamEngineId = keyof typeof ENGINES;
