import type { Reading } from '../gauges';

export interface SourceSchema {
  safeParse(
    value: unknown,
  ):
    | { readonly success: true; readonly data: unknown }
    | { readonly success: false; readonly error: { readonly message: string } };
}

export interface IngestPushSample {
  readonly value: unknown;
  readonly at: Date;
}

export interface IngestDefinition {
  readonly schema: SourceSchema;
  readonly combine: (samples: readonly IngestPushSample[]) => unknown;
  readonly readings: (value: unknown, at: Date) => readonly Reading[];
}

export interface SourceDefinition {
  readonly id: string;
  readonly intervalMs?: number;
  readonly credentials?: readonly string[];
  readonly schema?: SourceSchema;
  readonly readings?: (value: unknown, at: Date) => readonly Reading[];
  readonly ingest?: IngestDefinition;
}

export interface SourceRegistry {
  definitions(): readonly SourceDefinition[];
  get(id: string): SourceDefinition | undefined;
}

export function createSourceRegistry(
  definitions: readonly SourceDefinition[] = [],
): SourceRegistry {
  const byId = new Map<string, SourceDefinition>();
  for (const definition of definitions) {
    if (byId.has(definition.id)) {
      throw new Error(`duplicate source id: ${definition.id}`);
    }
    byId.set(definition.id, definition);
  }
  return {
    definitions: () => definitions,
    get: (id) => byId.get(id),
  };
}
