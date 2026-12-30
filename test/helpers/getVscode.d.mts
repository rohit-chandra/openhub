export function reason(err: unknown): string;
export function getVscode(version: string, options?: { waits?: number[]; get?: (version: string) => Promise<string>; log?: (line: string) => void }): Promise<string>;
