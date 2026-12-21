import { createFileRoute, redirect } from "@tanstack/react-router";
import { ChatPage } from "../features/chat/chat-page";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/chat")({
  // UX guard only — the API enforces auth on /api/ai/* regardless.
  beforeLoad: async ({ location }) => {
    const { data } = await authClient.getSession();
    if (!data) {
      throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    }
  },
  component: ChatPage,
});
