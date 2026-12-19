export function checkDatabase(pool: { query: (sql: string) => Promise<unknown> } | null | undefined): Promise<{ ready: boolean; dependency: 'postgres' }>;
