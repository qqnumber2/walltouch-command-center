import type { ExternalEdgeProvider, ModuleId, ProviderDescriptor } from "./contracts";
import { providerOnboardingIdSchema, type ProviderOnboardingId } from "./provisioning";

const onboardingProviders = {
  photos: { id: "photos", label: "Google Photos", private: true, launchMode: "externalEdge", url: "https://photos.google.com/" },
  robinhood: { id: "robinhood", label: "Robinhood", private: true, launchMode: "externalEdge", url: "https://robinhood.com/" },
  chatgpt: { id: "chatgpt", label: "ChatGPT", private: true, launchMode: "externalEdge", url: "https://chatgpt.com/" }
} as const satisfies Record<ProviderOnboardingId, ExternalEdgeProvider>;

export type OnboardingProviderDescriptor = (typeof onboardingProviders)[ProviderOnboardingId];

export function provisioningProviderFor(rawId: ProviderOnboardingId): OnboardingProviderDescriptor {
  const id = providerOnboardingIdSchema.parse(rawId);
  return structuredClone(onboardingProviders[id]);
}

export const chatgptWebFallback = {
  id: "chatgpt",
  label: "ChatGPT web fallback",
  private: true,
  launchMode: "externalEdge",
  url: "https://chatgpt.com/"
} as const satisfies ExternalEdgeProvider;

export function buildProviders(): ProviderDescriptor[] {
  const providers: ProviderDescriptor[] = [
    {
      id: "chatgpt",
      label: "ChatGPT",
      private: true,
      launchMode: "desktopApplication",
      applicationId: "chatgptDesktop"
    },
    {
      id: "trafficLab",
      label: "Traffic Research Lab",
      private: false,
      launchMode: "embeddedLocal"
    },
    {
      id: "pokemon",
      label: "Pokemon Guide",
      private: false,
      launchMode: "embeddedLocal"
    },
    {
      id: "robinhood",
      label: "Robinhood",
      private: true,
      launchMode: "externalEdge",
      url: "https://robinhood.com/"
    }
  ];

  return providers;
}

export function providerFor(id: string): ProviderDescriptor | undefined {
  return buildProviders().find((provider) => provider.id === id);
}

export type EdgeLaunchRoute =
  | { kind: "browser" }
  | { kind: "provider"; provider: ExternalEdgeProvider };

export function edgeLaunchRouteFor(id: ModuleId): EdgeLaunchRoute | undefined {
  if (id === "edge") return { kind: "browser" };
  const provider = providerFor(id);
  if (provider?.launchMode === "externalEdge") return { kind: "provider", provider };
  return undefined;
}
