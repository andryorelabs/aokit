import { defineModule } from "@aokit/module";

const authModels = `
model User {
  id            String    @id
  name          String
  email         String    @unique
  emailVerified Boolean   @default(false)
  image         String?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  sessions      Session[]
  accounts      Account[]

  @@map("user")
}

model Session {
  id        String   @id
  expiresAt DateTime
  token     String   @unique
  ipAddress String?
  userAgent String?
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([userId])
  @@map("session")
}

model Account {
  id                    String    @id
  accountId             String
  providerId            String
  userId                String
  user                  User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  accessToken           String?
  refreshToken          String?
  idToken               String?
  accessTokenExpiresAt  DateTime?
  refreshTokenExpiresAt DateTime?
  scope                 String?
  password              String?
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  @@index([userId])
  @@map("account")
}

model Verification {
  id         String   @id
  identifier String
  value      String
  expiresAt  DateTime
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  @@index([identifier])
  @@map("verification")
}
`;

export default defineModule({
  name: "better-auth",
  version: "2.0.0",
  description: "Better Auth authentication; needs Next (App Router) and Prisma.",
  provides: [{ capability: "auth", cardinality: { max: 1 } }],
  requires: [
    "orm:prisma",
    "web:app-router",
    "ext:db.schema@^1",
    "ext:next.proxy@^1",
    "ext:next.proxy-bypass@^1",
  ],
  files: [
    {
      from: "files/auth-core.ts.txt",
      to: "src/server/auth-core.ts",
      target: "web",
      ownership: "managed",
    },
    { from: "files/auth.ts.txt", to: "src/server/auth.ts", target: "web", ownership: "managed" },
    {
      from: "files/auth-gate.ts.txt",
      to: "src/server/auth-gate.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/auth-client.ts.txt",
      to: "src/lib/auth-client.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/route.ts.txt",
      to: "src/app/api/auth/[...all]/route.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/better-auth/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "better-auth": { range: "catalog", target: "web" },
      "server-only": { range: "catalog", target: "web" },
    },
    devDependencies: {
      auth: { range: "catalog", target: "web" },
    },
  },
  env: [
    {
      key: "BETTER_AUTH_SECRET",
      scope: "web",
      schema: "z.string().min(32)",
      visibility: "server",
      example: "",
    },
    {
      key: "BETTER_AUTH_URL",
      scope: "web",
      schema: "z.url()",
      visibility: "server",
      example: "http://localhost:3000",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      extensionPoint: "db.schema",
      range: "^1",
      region: "schema",
      content: authModels,
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## better-auth\n\nBetter Auth handles sign-in and sessions on the Next App Router Target, stored in Postgres through Prisma.\n\nKey files, in the web Target:\n\n- `src/server/auth-core.ts`: the server `auth` instance; add plugins and providers here. Jobs and scripts import it directly.\n- `src/server/auth.ts`: `auth`, `getSession()` and the `Session` type for Next server code; a client component that imports it fails the build.\n- `src/server/auth-gate.ts`: the proxy step that redirects visitors without a session cookie from `protectedPrefixes` to `/sign-in`. The list is empty by default.\n- `src/lib/auth-client.ts`: the browser `authClient`.\n- `src/app/api/auth/[...all]/route.ts`: the route handler for `/api/auth/*`.\n\nThe auth models live in the db Target (`{{target:db}}`), in `prisma/schema.prisma`, inside the `better-auth:schema` Region.\n\nThe gate is not authorization: every protected page, action and route handler must call `getSession()` and handle `null`.\n\nCommands:\n\n- `bun run auth:generate`: write the models the current config needs to `auth-review.prisma` in the web Target, for review. It never changes the schema.\n\nSet `BETTER_AUTH_SECRET` (32+ random characters) and `BETTER_AUTH_URL` in `.env`; aokit never generates secrets.\n\nUpgrading from 1.x: `src/lib/auth.ts` moved to `src/server/auth-core.ts` with your edits. Change your own imports of it to `src/server/auth`, or to `src/server/auth-core` in jobs and scripts.\n\nSkills:\n\n- `.claude/skills/better-auth/SKILL.md`: how to work on authentication.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "review",
      content: "auth-review.prisma",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "auth:generate":
            "rm -f {{target:web}}/auth-review.prisma && bun run --cwd {{target:web}} auth generate --config src/server/auth-core.ts --output auth-review.prisma --yes",
        },
      },
      unless: "env:encryption",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "auth:generate":
            "rm -f {{target:web}}/auth-review.prisma && bun run env:run bun run --cwd {{target:web}} auth generate --config src/server/auth-core.ts --output auth-review.prisma --yes",
        },
      },
      when: "env:encryption",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "next.proxy",
      range: "^1",
      from: "./server/auth-gate",
      named: ["authGateStep"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.proxy",
      range: "^1",
      element: "authGateStep",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.proxy-bypass",
      range: "^1",
      element: '"/api/auth"',
    },
  ],
  extensionPoints: [
    {
      name: "auth.plugins",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "plugins",
      file: "src/server/auth-core.ts",
    },
    {
      name: "auth.client-plugins",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "clientPlugins",
      file: "src/lib/auth-client.ts",
    },
    {
      name: "auth.protected-prefixes",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "protectedPrefixes",
      file: "src/server/auth-gate.ts",
    },
  ],
});
