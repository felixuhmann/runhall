import { SquarePen } from "lucide-react";
import { Navigate, useParams } from "react-router";
import { LinkButton } from "@/components/buttons";
import { NewThread } from "@/components/chat/new-thread";
import { Thread } from "@/components/chat/thread";
import { Screen } from "@/components/screen";
import { askPath, conversationPath } from "@/lib/ask";
import { useConversation } from "@/lib/use-conversation";
import { LoadedScreen, useShell } from "@/routes/shell";

export function Ask() {
  const { workspace } = useShell();
  return (
    <Screen title="Ask" workspace={workspace.name} isFilled>
      <NewThread
        agent={null}
        label="Question"
        placeholder="Ask about anything in your pages"
        welcome={
          <div className="mb-8 grid gap-2 text-center">
            <h2 className="text-2xl font-medium tracking-tight md:text-3xl">
              What do you want to know?
            </h2>
            <p className="text-sm text-muted-foreground">
              Answers come from the pages you can read. Only you see what you ask.
            </p>
          </div>
        }
      />
    </Screen>
  );
}

export function ConversationScreen() {
  const { workspace } = useShell();
  const { conversationId = "" } = useParams();
  return (
    <LoadedScreen query={useConversation(workspace.id, conversationId)} workspace={workspace}>
      {(conversation) =>
        conversation.agent ? (
          <Navigate
            to={conversationPath(workspace.id, conversation.agent.id, conversation.id)}
            replace
          />
        ) : (
          <Screen
            title="Ask"
            workspace={workspace.name}
            isFilled
            actions={
              <div className="md:hidden">
                <LinkButton icon={SquarePen} to={askPath(workspace.id)} variant="outline" size="sm">
                  New question
                </LinkButton>
              </div>
            }
          >
            <Thread key={conversation.id} conversation={conversation} />
          </Screen>
        )
      }
    </LoadedScreen>
  );
}
