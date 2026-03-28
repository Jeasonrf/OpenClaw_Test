import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolvePreferredOpenClawTmpDir } from "openclaw/plugin-sdk/sandbox";
import type {
  SpeechProviderConfig,
  SpeechProviderPlugin,
  SpeechProviderResolveConfigContext,
  SpeechSynthesisRequest,
  SpeechTelephonySynthesisRequest,
} from "openclaw/plugin-sdk/speech-core";

type SpeechSynthesisResult = {
  audioBuffer: Buffer;
  outputFormat: string;
  fileExtension: string;
  voiceCompatible: boolean;
};

type SpeechTelephonySynthesisResult = {
  audioBuffer: Buffer;
  outputFormat: string;
  sampleRate: number;
};

type CliConfig = {
  command: string;
  args?: string[];
  outputFormat?: string;
  timeoutMs?: number;
  cwd?: string;
  env?: Record<string, string>;
};

const DEFAULT_TIMEOUT_MS = 120_000;

function getConfig(cfg: SpeechProviderConfig): CliConfig | null {
  const command = typeof cfg.command === "string" ? cfg.command.trim() : "";
  if (!command) return null;
  return {
    command,
    args: Array.isArray(cfg.args)
      ? cfg.args.filter((a): a is string => typeof a === "string")
      : undefined,
    outputFormat: typeof cfg.outputFormat === "string" ? cfg.outputFormat : "mp3",
    timeoutMs: typeof cfg.timeoutMs === "number" ? cfg.timeoutMs : DEFAULT_TIMEOUT_MS,
    cwd: typeof cfg.cwd === "string" ? cfg.cwd : undefined,
    env:
      typeof cfg.env === "object" && cfg.env !== null
        ? (cfg.env as Record<string, string>)
        : undefined,
  };
}

function stripEmojis(text: string): string {
  return text
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function applyTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? "");
}

async function runCli(params: {
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs: number;
  text: string;
  outputPath: string;
}): Promise<void> {
  const values = {
    Text: params.text,
    OutputPath: params.outputPath,
    OutputDir: path.dirname(params.outputPath),
    OutputBase: path.basename(params.outputPath, path.extname(params.outputPath)),
  };
  const args = params.args.map((a) => applyTemplate(a, values));

  return new Promise((resolve, reject) => {
    const proc = spawn(params.command, args, {
      cwd: params.cwd,
      env: { ...process.env, ...params.env },
      timeout: params.timeoutMs,
    });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", (e) => reject(new Error(`CLI failed: ${e.message}`)));
    proc.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`CLI exit ${code}: ${stderr}`)),
    );
  });
}

function getExt(format: string): string {
  return format === "opus" ? "ogg" : format === "wav" ? "wav" : "mp3";
}

export function buildCliSpeechProvider(): SpeechProviderPlugin {
  return {
    id: "cli",
    label: "Local CLI",
    autoSelectOrder: 1000,

    resolveConfig(ctx: SpeechProviderResolveConfigContext): SpeechProviderConfig {
      return ctx.rawConfig;
    },

    isConfigured(ctx): boolean {
      return getConfig(ctx.providerConfig) !== null;
    },

    async synthesize(req: SpeechSynthesisRequest): Promise<SpeechSynthesisResult> {
      const config = getConfig(req.providerConfig);
      if (!config) throw new Error("CLI TTS not configured");

      const format = req.target === "voice-note" ? "opus" : (config.outputFormat ?? "mp3");
      const ext = getExt(format);
      const tempRoot = resolvePreferredOpenClawTmpDir();
      const tempDir = mkdtempSync(path.join(tempRoot, "tts-"));
      const outputPath = path.join(tempDir, `output.${ext}`);

      try {
        await runCli({
          command: config.command,
          args: config.args ?? ["{{Text}}", "-o", "{{OutputPath}}"],
          cwd: config.cwd,
          env: config.env,
          timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          text: stripEmojis(req.text),
          outputPath,
        });
        return {
          audioBuffer: readFileSync(outputPath),
          outputFormat: format,
          fileExtension: ext,
          voiceCompatible: req.target === "voice-note",
        };
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    },

    async synthesizeTelephony(
      req: SpeechTelephonySynthesisRequest,
    ): Promise<SpeechTelephonySynthesisResult> {
      const result = await this.synthesize!({
        ...req,
        target: "voice-note",
      });
      return {
        audioBuffer: result.audioBuffer,
        outputFormat: result.outputFormat,
        sampleRate: 16000,
      };
    },
  };
}
