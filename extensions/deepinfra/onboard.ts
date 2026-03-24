import {
  createModelCatalogPresetAppliers,
  type OpenClawConfig,
} from "openclaw/plugin-sdk/provider-onboard";
import { buildDeepInfraProvider } from "./provider-catalog.js";
import { DEEPINFRA_BASE_URL, DEEPINFRA_DEFAULT_MODEL_REF } from "./provider-models.js";

export { DEEPINFRA_BASE_URL, DEEPINFRA_DEFAULT_MODEL_REF };

const deepinfraPresetAppliers = createModelCatalogPresetAppliers({
  primaryModelRef: DEEPINFRA_DEFAULT_MODEL_REF,
  resolveParams: (_cfg: OpenClawConfig) => ({
    providerId: "deepinfra",
    api: "openai-completions",
    baseUrl: DEEPINFRA_BASE_URL,
    catalogModels: buildDeepInfraProvider().models ?? [],
    aliases: [{ modelRef: DEEPINFRA_DEFAULT_MODEL_REF, alias: "DeepInfra" }],
  }),
});

export function applyDeepInfraProviderConfig(cfg: OpenClawConfig): OpenClawConfig {
  return deepinfraPresetAppliers.applyProviderConfig(cfg);
}

export function applyDeepInfraConfig(cfg: OpenClawConfig): OpenClawConfig {
  return deepinfraPresetAppliers.applyConfig(cfg);
}
