import { Body, Button, Container, Head, Heading, Html, Preview, Text } from "react-email";

import { EmailTailwind } from "./_shared/email-tailwind";

interface WelcomeEmailProps {
  name?: string;
  url?: string;
}

/**
 * A starter template; preview it with `bun run email:dev`.
 */
export default function WelcomeEmail({
  name = "there",
  url = "https://example.com",
}: WelcomeEmailProps) {
  return (
    <Html>
      <EmailTailwind>
        <Head />
        <Body className="m-0 bg-background py-8 font-sans text-foreground">
          <Preview>Welcome aboard</Preview>
          <Container className="rounded-lg border border-solid border-border bg-card p-8">
            <Heading className="mt-0 text-2xl text-card-foreground">Welcome, {name}</Heading>
            <Text className="text-muted-foreground">Thanks for signing up.</Text>
            <Button
              className="rounded-md bg-primary px-5 py-3 font-medium text-primary-foreground"
              href={url}
            >
              Get started
            </Button>
          </Container>
        </Body>
      </EmailTailwind>
    </Html>
  );
}
