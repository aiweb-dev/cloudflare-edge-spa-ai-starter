import { aiDevtoolsPlugin } from "@tanstack/react-ai-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

// Loaded only in development (see main.tsx). `connectToServerBus` lets the panel receive
// events from the bus that `@tanstack/devtools-vite` starts on port 4206.
export default function AppDevtools() {
  return (
    <TanStackDevtools
      plugins={[aiDevtoolsPlugin()]}
      eventBusConfig={{ connectToServerBus: true }}
    />
  );
}
