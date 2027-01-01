declare module "prisma/config" {
  export function defineConfig(config: {
    schema: string;
    migrations: { path: string };
    datasource: { url: string | undefined; shadowDatabaseUrl: string | undefined };
  }): object;
}

declare module "pg" {
  export class Client {
    constructor(config: { connectionString: string });
    connect(): Promise<void>;
    query(statement: string): Promise<unknown>;
    end(): Promise<void>;
  }
}
