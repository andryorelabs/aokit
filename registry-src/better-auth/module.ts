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
  version: "2.0.2",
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
        "\n## better-auth\n\n- The proxy gate is not authorization: every protected page, action and route handler must call `getSession()` and handle `null`.\n- `getSession()` comes from `src/server/auth`; jobs and scripts import `src/server/auth-core` instead.\n- `bun run auth:generate` writes `auth-review.prisma` for review only; copy changes into the `better-auth:schema` Region in `{{target:db}}`.\n- Set `BETTER_AUTH_SECRET` (32+ random characters) and `BETTER_AUTH_URL` in `.env`; aokit never generates secrets.\n- Upgrading from 1.x: `src/lib/auth.ts` is now `src/server/auth-core.ts`; update your imports.\n",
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
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: {
        workspaces: {
          "{{target:web}}": {
            entry: ["src/lib/auth-client.ts", "src/server/auth.ts", "src/server/auth-gate.ts"],
          },
        },
      },
      when: "unused-code",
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
