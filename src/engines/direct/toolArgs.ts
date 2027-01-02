/**
 * The input of a tool call, as the model wrote it. A tool must never run with less than the model
 * meant: when the text is cut off or is no JSON object, there is no input, and the call is not run.
 */
export function toolInput(args: string): Record<string, unknown> | undefined {
  const text = args.trim();
  // A tool without parameters: many models send nothing at all.
  if (!text) return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
    // Some small models wrap the object in a string.
    if (typeof value === 'string') value = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (value === null) return {};
  return typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** In the chat, on the step that did not run. */
export const BROKEN_CALL = 'Not run: the call arrived incomplete. The model was asked to send it again.';
/** What the model is told. */
export const BROKEN_CALL_ANSWER = 'This call was NOT run: its arguments arrived incomplete or were not a JSON object. Send the call again with the complete arguments.';
/** So many steps in a row with nothing but broken calls end the reply. */
export const MAX_BROKEN_ROUNDS = 3;
export const BROKEN_STOP = 'The model sent incomplete tool calls three times in a row, so the reply stopped here. Try again, or pick another model.';
