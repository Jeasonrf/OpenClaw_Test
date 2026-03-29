import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../config/config.js";

const ensureOpenClawModelsJsonMock = vi.fn<
  (config: unknown, agentDir: unknown) => Promise<{ agentDir: string; wrote: boolean }>
>(async () => ({ agentDir: "/tmp/agent", wrote: false }));
const resolveModelAsyncMock = vi.fn<
  (
    provider: unknown,
    modelId: unknown,
    agentDir: unknown,
    cfg: unknown,
    options?: unknown,
  ) => Promise<{ model: { id: string; provider: string; api: string } }>
>(async () => ({
  model: {
    id: "gpt-5.4",
    provider: "openai-codex",
    api: "openai-codex-responses",
  },
}));
const applyConfiguredSessionUsageCacheLimitMock = vi.fn<(cfg: unknown) => void>();
const prewarmSessionUsageCacheMock = vi.fn<(params: unknown) => Promise<void>>(async () => {});
const resolveAgentSessionDirsMock = vi.fn<(stateDir: string) => Promise<string[]>>(async () => []);
const loadInternalHooksMock = vi.fn<(cfg: unknown, workspaceDir: unknown) => Promise<number>>(
  async () => 0,
);
const startPluginServicesMock = vi.fn<(params: unknown) => Promise<null>>(async () => null);
const startGatewayMemoryBackendMock = vi.fn<(params: unknown) => Promise<void>>(async () => {});

vi.mock("../agents/session-dirs.js", () => ({
  resolveAgentSessionDirs: (stateDir: string) => resolveAgentSessionDirsMock(stateDir),
}));

vi.mock("../agents/session-write-lock.js", () => ({
  cleanStaleLockFiles: vi.fn(async () => {}),
}));

vi.mock("../agents/agent-paths.js", () => ({
  resolveOpenClawAgentDir: () => "/tmp/agent",
}));

vi.mock("../agents/models-config.js", () => ({
  ensureOpenClawModelsJson: (config: unknown, agentDir: unknown) =>
    ensureOpenClawModelsJsonMock(config, agentDir),
}));

vi.mock("../agents/pi-embedded-runner/model.js", () => ({
  resolveModelAsync: (
    provider: unknown,
    modelId: unknown,
    agentDir: unknown,
    cfg: unknown,
    options?: unknown,
  ) => resolveModelAsyncMock(provider, modelId, agentDir, cfg, options),
}));

vi.mock("../config/paths.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../config/paths.js")>();
  return {
    ...actual,
    resolveStateDir: () => "/tmp/openclaw-state",
  };
});

vi.mock("../hooks/gmail-watcher-lifecycle.js", () => ({
  startGmailWatcherWithLogs: vi.fn(async () => {}),
}));

vi.mock("../hooks/internal-hooks.js", () => ({
  clearInternalHooks: vi.fn(),
  createInternalHookEvent: vi.fn(() => ({})),
  triggerInternalHook: vi.fn(async () => {}),
}));

vi.mock("../hooks/loader.js", () => ({
  loadInternalHooks: (cfg: unknown, workspaceDir: unknown) =>
    loadInternalHooksMock(cfg, workspaceDir),
}));

vi.mock("../infra/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../infra/env.js")>();
  return {
    ...actual,
    isTruthyEnvValue: (value: string | undefined) => value === "1",
  };
});

vi.mock("../plugins/services.js", () => ({
  startPluginServices: (params: unknown) => startPluginServicesMock(params),
}));

vi.mock("./server-restart-sentinel.js", () => ({
  scheduleRestartSentinelWake: vi.fn(async () => {}),
  shouldWakeFromRestartSentinel: () => false,
}));

vi.mock("./server-startup-memory.js", () => ({
  startGatewayMemoryBackend: (params: unknown) => startGatewayMemoryBackendMock(params),
}));

vi.mock("./session-utils.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session-utils.js")>();
  return {
    ...actual,
    applyConfiguredSessionUsageCacheLimit: (cfg: unknown) =>
      applyConfiguredSessionUsageCacheLimitMock(cfg),
    prewarmSessionUsageCache: (params: unknown) => prewarmSessionUsageCacheMock(params),
  };
});

describe("gateway startup primary model warmup", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    ensureOpenClawModelsJsonMock.mockClear();
    resolveModelAsyncMock.mockClear();
    applyConfiguredSessionUsageCacheLimitMock.mockClear();
    prewarmSessionUsageCacheMock.mockClear();
    resolveAgentSessionDirsMock.mockReset();
    resolveAgentSessionDirsMock.mockImplementation(async () => []);
    loadInternalHooksMock.mockClear();
    startPluginServicesMock.mockClear();
    startGatewayMemoryBackendMock.mockClear();
  });

  it("prewarms an explicit configured primary model", async () => {
    const { __testing } = await import("./server-startup.js");
    const cfg = {
      agents: {
        defaults: {
          model: {
            primary: "openai-codex/gpt-5.4",
          },
        },
      },
    } as OpenClawConfig;

    await __testing.prewarmConfiguredPrimaryModel({
      cfg,
      log: { warn: vi.fn() },
    });

    expect(ensureOpenClawModelsJsonMock).toHaveBeenCalledWith(cfg, "/tmp/agent");
    expect(resolveModelAsyncMock).toHaveBeenCalledWith(
      "openai-codex",
      "gpt-5.4",
      "/tmp/agent",
      cfg,
      {
        retryTransientProviderRuntimeMiss: true,
      },
    );
  });

  it("skips warmup when no explicit primary model is configured", async () => {
    const { __testing } = await import("./server-startup.js");

    await __testing.prewarmConfiguredPrimaryModel({
      cfg: {} as OpenClawConfig,
      log: { warn: vi.fn() },
    });

    expect(ensureOpenClawModelsJsonMock).not.toHaveBeenCalled();
    expect(resolveModelAsyncMock).not.toHaveBeenCalled();
  });

  it("applies the configured session usage cache limit before startup awaits", async () => {
    vi.stubEnv("OPENCLAW_SKIP_CHANNELS", "1");
    let releaseSessionDirs: (() => void) | undefined;
    resolveAgentSessionDirsMock.mockImplementationOnce(
      () =>
        new Promise<string[]>((resolve) => {
          releaseSessionDirs = () => resolve([]);
        }),
    );
    const { startGatewaySidecars } = await import("./server-startup.js");
    const cfg = {
      gateway: {
        sessionsList: {
          usageCacheMaxEntries: 123,
        },
      },
    } as OpenClawConfig;

    const startupPromise = startGatewaySidecars({
      cfg,
      pluginRegistry: {} as never,
      defaultWorkspaceDir: "/tmp/workspace",
      deps: {} as never,
      startChannels: vi.fn(async () => {}),
      log: { info: vi.fn(), warn: vi.fn() },
      logHooks: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      logChannels: { info: vi.fn(), error: vi.fn() },
    });

    expect(applyConfiguredSessionUsageCacheLimitMock).toHaveBeenCalledWith(cfg);
    expect(prewarmSessionUsageCacheMock).not.toHaveBeenCalled();

    releaseSessionDirs?.();
    await startupPromise;

    expect(prewarmSessionUsageCacheMock).toHaveBeenCalledWith({
      cfg,
      log: expect.objectContaining({
        info: expect.any(Function),
        warn: expect.any(Function),
      }),
    });
  });
});
