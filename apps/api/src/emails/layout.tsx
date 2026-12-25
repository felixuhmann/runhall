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
const color = { text: "#202125", secondary: "#53565f", muted: "#6c707b", border: "#e5e6eb" };
const paragraph: CSSProperties = {
  margin: "0 0 16px",
  color: color.secondary,
  fontSize: 16,
  lineHeight: "24px",
};
const small: CSSProperties = { ...paragraph, color: color.muted, fontSize: 14, lineHeight: "20px" };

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
          fontFamily: "Inter, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
        }}
      >
        <Container style={{ maxWidth: 560, padding: "40px 24px" }}>
          <Text style={{ margin: "0 0 32px", color: color.text, fontSize: 18, fontWeight: 600 }}>
            Runhall
          </Text>
          <Heading
            style={{ margin: "0 0 16px", color: color.text, fontSize: 26, lineHeight: "34px" }}
          >
            {title}
          </Heading>
          <Text style={paragraph}>{children}</Text>
          <Section data-skip-in-text style={{ margin: "24px 0" }}>
            <Button
              href={action.url}
              style={{
                padding: "12px 20px",
                borderRadius: 8,
                backgroundColor: color.text,
                color: "#ffffff",
                fontSize: 16,
              }}
            >
              {action.label}
            </Button>
          </Section>
          <Text style={{ ...small, wordBreak: "break-all" }}>
            Or open this link:
            <br />
            <Link href={action.url} style={{ color: "#4551cf" }}>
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
