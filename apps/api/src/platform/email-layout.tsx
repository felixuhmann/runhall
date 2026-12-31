import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "react-email";
import type { CSSProperties, ReactNode } from "react";

// Mail apps ignore stylesheets and custom properties, so these repeat the web app's tokens.
const color = {
  foreground: "#0a0a0a",
  mutedForeground: "#737373",
  primary: "#171717",
  primaryForeground: "#fafafa",
  border: "#e5e5e5",
};
const paragraph: CSSProperties = {
  margin: "0 0 16px",
  color: color.foreground,
  fontSize: 16,
  lineHeight: "24px",
};
const small: CSSProperties = {
  ...paragraph,
  color: color.mutedForeground,
  fontSize: 14,
  lineHeight: "20px",
};

export function EmailLayout({
  preview,
  title,
  action,
  footnote,
  children,
}: {
  /** Follows the subject in the inbox list. */
  preview: string;
  title: string;
  action: { label: string; url: string };
  footnote: string;
  children: ReactNode;
}) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body
        style={{
          margin: 0,
          backgroundColor: "#ffffff",
          fontFamily: "Geist, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
        }}
      >
        <Container style={{ maxWidth: 560, padding: "40px 24px" }}>
          <Text
            style={{ margin: "0 0 32px", color: color.foreground, fontSize: 18, fontWeight: 600 }}
          >
            Runhall
          </Text>
          <Heading
            style={{
              margin: "0 0 16px",
              color: color.foreground,
              fontSize: 24,
              lineHeight: "32px",
            }}
          >
            {title}
          </Heading>
          <Text style={paragraph}>{children}</Text>
          <Section data-skip-in-text style={{ margin: "24px 0" }}>
            <Button
              href={action.url}
              style={{
                padding: "10px 16px",
                borderRadius: 10,
                backgroundColor: color.primary,
                color: color.primaryForeground,
                fontSize: 16,
              }}
            >
              {action.label}
            </Button>
          </Section>
          <Text style={{ ...small, wordBreak: "break-all" }}>
            Or open this link:
            <br />
            <Link
              href={action.url}
              style={{ color: color.foreground, textDecoration: "underline" }}
            >
              {action.url}
            </Link>
          </Text>
          <Hr style={{ margin: "32px 0 16px", borderColor: color.border }} />
          <Text style={small}>{footnote}</Text>
        </Container>
      </Body>
    </Html>
  );
}
