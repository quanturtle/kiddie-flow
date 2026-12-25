declare module 'node:fs' {
  export interface FSWatcher {
    close(): void;
  }
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function writeFileSync(path: string, data: string, encoding: 'utf8'): void;
  export function watch(
    filename: string,
    listener: (eventType: string, filename: string | null) => void
  ): FSWatcher;
}

declare module 'node:path' {
  export function join(...paths: string[]): string;
}

declare module 'node:http' {
  export interface IncomingMessage {
    method?: string;
    url?: string;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }
  export interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    write(chunk: string): boolean;
    end(chunk?: string): void;
    flushHeaders?: () => void;
  }
}

declare const process: {
  cwd(): string;
};

declare const Buffer: {
  concat(list: Uint8Array[]): { toString(encoding: 'utf8'): string };
};

declare function setTimeout(handler: () => void, timeout?: number): number;
declare function clearTimeout(id: number): void;
declare function setInterval(handler: () => void, timeout?: number): number;
declare function clearInterval(id: number): void;
