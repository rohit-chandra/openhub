import type { EngineId } from './types';

/**
 * Why a reply failed, in plain words, for the causes that a provider's own words leave unexplained:
 * a certificate this computer does not trust, and a model the account cannot use. What was reported
 * stays behind it, for a search or a bug report. Every other error is shown as it came.
 */

const UNTRUSTED = /SELF_SIGNED_CERT|self[- ]signed certificate|UNABLE_TO_VERIFY_LEAF_SIGNATURE|unable to verify the first certificate|UNABLE_TO_GET_ISSUER_CERT|unable to get (?:local )?issuer certificate|CERT_UNTRUSTED|invalid peer certificate|UnknownIssuer/i;
const EXPIRED = /CERT_HAS_EXPIRED|certificate (?:has|is) expired/i;
const OTHER_ADDRESS = /ERR_TLS_CERT_ALTNAME_INVALID|does not match certificate's altnames|NotValidForName/i;
const NO_MODEL =
  /model_not_found|\bmodel\b[^.\n]{0,120}\b(?:does not exist|not found|is not supported when using)|(?:does not|don't|do not) have access to (?:the )?model|(?:^|\): )model: [\w./:@-]+\.*$/i;

/** The variable that names a certificate file, tried with each real CLI: Codex does not read Node's. */
export const certificateVariable = (engine: EngineId): string => (engine === 'codex' ? 'CODEX_CA_CERTIFICATE' : 'NODE_EXTRA_CA_CERTS');

/** Trying again does not help. */
export const isCertificateProblem = (error: string): boolean => EXPIRED.test(error) || OTHER_ADDRESS.test(error) || UNTRUSTED.test(error) || /invalid peer certificate/i.test(error);

export const isModelProblem = (error: string): boolean => NO_MODEL.test(error);

function plain(engine: EngineId, error: string): string | undefined {
  if (EXPIRED.test(error)) return "The certificate of the model's server has expired. Check the date of this computer. If it is right, whoever runs the server has to renew it.";
  if (OTHER_ADDRESS.test(error)) return "The certificate of the model's server is made out to another address. Check the address of this provider.";
  if (UNTRUSTED.test(error)) return `This computer does not trust the certificate of the model's server. Behind a company proxy that is usual: set the environment variable ${certificateVariable(engine)} to your company's certificate file (.pem), then close VS Code and start it again.`;
  if (isModelProblem(error)) return 'You cannot use this model here. Its name may be wrong, or your account or key has no access to it. Choose another model.';
  return undefined;
}

export function plainFailure(engine: EngineId, error: string): string {
  // Claude Code says both in plain words itself, with the same advice.
  if (engine === 'claude-code') return error;
  const text = plain(engine, error);
  if (!text) return error;
  // OpenCode 2 adds advice for its own background service, which OpenHub does not use.
  const said = error.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  return `${text} (${said})`;
}

/** Codex tries again for minutes and names no cause: said in the reply once it has tried twice. */
export const CODEX_UNREACHABLE = `Codex cannot reach its server and keeps trying. Check your internet connection. Behind a company proxy Codex may not trust its certificate: set the environment variable ${certificateVariable('codex')} to your company's certificate file (.pem), then close VS Code and start it again.`;
