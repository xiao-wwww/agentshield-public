declare module "*/runtime/engine.js" {
  export function manifestAllowsPeer(target: string, manifest: unknown): boolean;
}
declare module "*/runtime/kernel.js" {
  export class AgentNetwork {
    constructor(config: Record<string, unknown>, name: string);
    readonly name: string;
    readonly config: Record<string, unknown>;
    findFrontMan(): string;
    classifyTool(reference: string): { kind: string };
  }
  export function validateNetwork(network: AgentNetwork): { errors?: string[]; warnings?: string[] };
}
