// What went wrong with a request, in words that say what to do: used by the model download and by
// dictation with the user's own key.

/** Causes OpenHub offers a fix for (VS Code's proxy settings). */
export type NetCause = 'proxy' | 'certificate';
export interface NetProblem {
  text: string;
  cause?: NetCause;
}

const CERT = /^(SELF_SIGNED_CERT|DEPTH_ZERO_SELF_SIGNED|UNABLE_TO_(GET_ISSUER|VERIFY)|CERT_|ERR_TLS_CERT)/;

/** A request that got no answer. `code`: Node's error code; undefined when it is not one this knows. */
export function connectionProblem(code: string | undefined, host: string): NetProblem | undefined {
  if (!code) return undefined;
  if (CERT.test(code)) return { cause: 'certificate', text: `The certificate shown for ${host} is not one VS Code trusts. That usually means security software on your network inspects the connection. Ask your IT team to allow ${host}, or check the proxy settings` };
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return { cause: 'proxy', text: `${host} could not be found. Check your internet connection; on a company network you may need to set a proxy` };
    case 'ECONNREFUSED':
      return { text: `${host} refused the connection. Check the address, and that the server is running` };
    case 'ECONNRESET':
    case 'EPIPE':
    case 'EPROTO':
      return { cause: 'proxy', text: `The connection to ${host} was cut off. A proxy or firewall on your network may block it` };
    case 'ETIMEDOUT':
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return { cause: 'proxy', text: `${host} did not answer. Check your internet connection; on a company network you may need to set a proxy` };
    default:
      return undefined;
  }
}

/** An answer that is an error everywhere. `detail`: the server's own words, to tell a used-up plan from a busy moment. */
export function statusProblem(status: number, host: string, detail = ''): NetProblem | undefined {
  if (status === 407) return { cause: 'proxy', text: "Your network's proxy wants a sign-in (HTTP 407). Add it to VS Code's proxy settings" };
  if (status === 402 || (status === 429 && /quota|billing|credit|balance|spend/i.test(detail))) return { text: `The account of this key has reached its limit at ${host}. Check its plan and billing` };
  if (status === 429) return { text: `${host} is getting too many requests right now. Wait a minute, then try again` };
  if (status === 408 || (status >= 502 && status <= 504) || status === 529) return { text: `${host} is overloaded or has a problem right now (HTTP ${status}). Try again in a few minutes` };
  return undefined;
}
