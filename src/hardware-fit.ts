import { z } from "zod";

export const QUANT_BPW = {
  BF16: 16.0,
  FP16: 16.0,
  Q8_0: 8.5,
  Q6_K: 6.56,
  Q5_K_M: 5.68,
  Q4_K_M: 4.85,
  "4bit": 4.85,
  IQ4_XS: 4.25,
  Q3_K_M: 3.89,
  "2bit": 2.65
} as const;

export type QuantFormat = keyof typeof QUANT_BPW;

export const KV_CACHE_BYTES_PER_ELEM = {
  f16: 2.0,
  q8_0: 34 / 32, // ggml block_q8_0: 2B scale + 32B weights = 1.0625 B/elem
  q4_0: 18 / 32 // ggml block_q4_0: 2B scale + 16B weights = 0.5625 B/elem
} as const;

export type KvCacheQuant = keyof typeof KV_CACHE_BYTES_PER_ELEM;

export type ModelPresetId =
  | "qwen4-35b-a3b-4bit"
  | "qwen4-35b-a3b-2bit"
  | "bggpt-4-q3.8-27b-q4"
  | "llama-3.3-70b-q4"
  | "qwen2.5-coder-14b-q4"
  | "gemma-3-12b-q4";

export interface ModelPreset {
  id: ModelPresetId;
  label: string;
  ggufFilename: string;
  totalParamsB: number;
  activeParamsB: number;
  quant: QuantFormat;
  /** Exact measured GGUF weights size when known (e.g. models with PLE tables). */
  measuredWeightsGiB?: number;
  layers: number;
  kvHeads: number;
  headDim: number;
  defaultContextLength: number;
  defaultKvCacheQuant: KvCacheQuant;
  visionMmprojGiB: number;
  supportsLazyPle?: boolean;
  pleStreamableGiB?: number;
  notes: string;
}

export const MODEL_PRESETS: Record<ModelPresetId, ModelPreset> = {
  "qwen4-35b-a3b-4bit": {
    id: "qwen4-35b-a3b-4bit",
    label: "Qwen 4 35B-A3B (4-bit Near-BF16 MoE + Vision)",
    ggufFilename: "Qwen4-35B-A3B-Cloudroom-4bit.gguf",
    totalParamsB: 35,
    activeParamsB: 3,
    quant: "4bit",
    measuredWeightsGiB: 29.27,
    layers: 40,
    kvHeads: 4,
    headDim: 128,
    defaultContextLength: 65536,
    defaultKvCacheQuant: "q8_0",
    visionMmprojGiB: 0.84,
    supportsLazyPle: true,
    pleStreamableGiB: 10.73,
    notes: "MoE (3B active / 35B total) with 10.73 GiB per-layer embeddings (PLE) streamable off NVMe via --load-mode none --lazy-mode on."
  },
  "qwen4-35b-a3b-2bit": {
    id: "qwen4-35b-a3b-2bit",
    label: "Qwen 4 35B-A3B (2-bit Fast MoE + Vision)",
    ggufFilename: "Qwen4-35B-A3B-Cloudroom-2bit.gguf",
    totalParamsB: 35,
    activeParamsB: 3,
    quant: "2bit",
    measuredWeightsGiB: 22.45,
    layers: 40,
    kvHeads: 4,
    headDim: 128,
    defaultContextLength: 65536,
    defaultKvCacheQuant: "q4_0",
    visionMmprojGiB: 0.84,
    supportsLazyPle: true,
    pleStreamableGiB: 10.73,
    notes: "Fast 2-bit MoE variant; combines --load-mode none --lazy-mode on with q4_0 KV cache for high prompt prefill on 12 GB GPUs."
  },
  "bggpt-4-q3.8-27b-q4": {
    id: "bggpt-4-q3.8-27b-q4",
    label: "INSAIT BgGPT 4 27B (Q4_K_M Dense)",
    ggufFilename: "BgGPT-4-27B-Q4_K_M.gguf",
    totalParamsB: 27.2,
    activeParamsB: 27.2,
    quant: "Q4_K_M",
    measuredWeightsGiB: 16.5,
    layers: 62,
    kvHeads: 16,
    headDim: 128,
    defaultContextLength: 16384,
    defaultKvCacheQuant: "q8_0",
    visionMmprojGiB: 0,
    notes: "Dense 27B Bulgarian-specialist model; fits cleanly in 24 GB VRAM or runs hybrid on 12-16 GB VRAM + 32 GB RAM."
  },
  "llama-3.3-70b-q4": {
    id: "llama-3.3-70b-q4",
    label: "Llama 3.3 70B Instruct (Q4_K_M Dense)",
    ggufFilename: "Llama-3.3-70B-Instruct-Q4_K_M.gguf",
    totalParamsB: 70.6,
    activeParamsB: 70.6,
    quant: "Q4_K_M",
    measuredWeightsGiB: 42.5,
    layers: 80,
    kvHeads: 8,
    headDim: 128,
    defaultContextLength: 16384,
    defaultKvCacheQuant: "q8_0",
    visionMmprojGiB: 0,
    notes: "Dense 70B flagship; needs 48 GB+ VRAM for full GPU speed or 24 GB VRAM + 64 GB RAM for usable hybrid offload."
  },
  "qwen2.5-coder-14b-q4": {
    id: "qwen2.5-coder-14b-q4",
    label: "Qwen 2.5 Coder 14B Instruct (Q4_K_M Dense)",
    ggufFilename: "Qwen2.5-Coder-14B-Instruct-Q4_K_M.gguf",
    totalParamsB: 14.7,
    activeParamsB: 14.7,
    quant: "Q4_K_M",
    measuredWeightsGiB: 8.99,
    layers: 48,
    kvHeads: 8,
    headDim: 128,
    defaultContextLength: 16384,
    defaultKvCacheQuant: "q8_0",
    visionMmprojGiB: 0,
    notes: "Strong 14B dense coding model; fits 100% in 12 GB VRAM at 8K-12K context with quantized KV cache."
  },
  "gemma-3-12b-q4": {
    id: "gemma-3-12b-q4",
    label: "Gemma 3 12B Instruct (Q4_K_M Dense)",
    ggufFilename: "gemma-3-12b-it-Q4_K_M.gguf",
    totalParamsB: 12.2,
    activeParamsB: 12.2,
    quant: "Q4_K_M",
    measuredWeightsGiB: 7.3,
    layers: 48,
    kvHeads: 8,
    headDim: 256,
    defaultContextLength: 8192,
    defaultKvCacheQuant: "q8_0",
    visionMmprojGiB: 0,
    notes: "Compact 12B dense model; fits 100% inside 12 GB VRAM with comfortable headroom."
  }
};

export const MODEL_PRESET_IDS = Object.keys(MODEL_PRESETS) as [ModelPresetId, ...ModelPresetId[]];

export const QUANT_FORMATS = Object.keys(QUANT_BPW) as [QuantFormat, ...QuantFormat[]];

export const KV_CACHE_QUANTS = ["f16", "q8_0", "q4_0"] as const;

export const hardwareFitInputShape = {
  vramGb: z.number().min(0).max(1024).describe("Available GPU VRAM in GB (use 0 for CPU-only)."),
  ramGb: z.number().min(2).max(4096).describe("Installed system RAM in GB."),
  preset: z
    .enum(MODEL_PRESET_IDS)
    .optional()
    .describe(
      "Built-in model preset: qwen4-35b-a3b-4bit, qwen4-35b-a3b-2bit, bggpt-4-q3.8-27b-q4, llama-3.3-70b-q4, qwen2.5-coder-14b-q4, or gemma-3-12b-q4."
    ),
  modelName: z.string().min(1).max(120).optional().describe("Optional display name for custom models."),
  totalParamsB: z
    .number()
    .positive()
    .max(2000)
    .optional()
    .describe("Total model parameters in billions (required when preset is omitted)."),
  activeParamsB: z
    .number()
    .positive()
    .max(2000)
    .optional()
    .describe("Active parameters per token in billions for MoE models (defaults to totalParamsB)."),
  quant: z
    .enum(QUANT_FORMATS)
    .optional()
    .describe("Weight quantization format (Q4_K_M, Q8_0, IQ4_XS, Q5_K_M, Q6_K, Q3_K_M, 2bit, 4bit, BF16, FP16)."),
  contextLength: z
    .number()
    .int()
    .min(512)
    .max(1048576)
    .optional()
    .describe("Target context window in tokens (e.g. 8192, 16384, 32768, 65536)."),
  kvCacheQuant: z
    .enum(KV_CACHE_QUANTS)
    .optional()
    .describe("KV cache quantization format: f16, q8_0, or q4_0."),
  layers: z.number().int().min(1).max(256).optional().describe("Transformer layer count (auto-estimated if omitted)."),
  kvHeads: z.number().int().min(1).max(128).optional().describe("Key/Value attention head count (GQA)."),
  headDim: z.number().int().min(32).max(512).optional().describe("Dimension per attention head (typically 128 or 256)."),
  visionMmprojGiB: z
    .number()
    .min(0)
    .max(16)
    .optional()
    .describe("Optional multimodal vision projector (mmproj) size in GiB."),
  overheadGiB: z
    .number()
    .min(0.2)
    .max(8)
    .optional()
    .describe("Compute graph & runtime buffer overhead in GiB (default 1.0).")
};

export const hardwareFitInputSchema = z.object(hardwareFitInputShape);

export type HardwareFitInput = z.infer<typeof hardwareFitInputSchema>;

export type FitMode = "full_vram" | "hybrid_vram_ram" | "lazy_nvme_offload" | "cpu_only" | "insufficient";

export type SpeedTier = "blazing" | "fast" | "usable" | "slow" | "very_slow";

export interface HardwareFitReport {
  model: {
    presetId: ModelPresetId | null;
    label: string;
    architecture: "dense" | "moe";
    totalParamsB: number;
    activeParamsB: number;
    quant: QuantFormat;
    bitsPerWeight: number;
    contextLength: number;
    kvCacheQuant: KvCacheQuant;
    layers: number;
    kvHeads: number;
    headDim: number;
  };
  hardware: {
    vramGb: number;
    ramGb: number;
    osReserveRamGiB: number;
    usableRamGiB: number;
    combinedUsableGiB: number;
  };
  memoryBreakdownGiB: {
    weightsGiB: number;
    kvCacheGiB: number;
    visionMmprojGiB: number;
    overheadGiB: number;
    totalRequiredGiB: number;
    activeWorkingSetGiB: number;
  };
  placement: {
    fitMode: FitMode;
    fitsFullyInVram: boolean;
    needsLazyMode: boolean;
    gpuLayers: number;
    totalLayers: number;
    vramUsedGiB: number;
    ramUsedGiB: number;
    nvmeStreamGiB: number;
    vramHeadroomGiB: number;
  };
  performance: {
    speedTier: SpeedTier;
    summary: string;
  };
  llamaServer: {
    flags: string[];
    command: string;
  };
  recommendations: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function estimateDefaultLayers(totalParamsB: number): number {
  if (totalParamsB <= 4) return 28;
  if (totalParamsB <= 10) return 32;
  if (totalParamsB <= 16) return 40;
  if (totalParamsB <= 36) return 48;
  if (totalParamsB <= 55) return 64;
  return 80;
}

export function estimateWeightsGiB(totalParamsB: number, quant: QuantFormat): number {
  const bpw = QUANT_BPW[quant];
  return (totalParamsB * 1e9 * (bpw / 8)) / 1024 ** 3;
}

export function estimateKvCacheGiB(
  layers: number,
  kvHeads: number,
  headDim: number,
  contextLength: number,
  kvCacheQuant: KvCacheQuant
): number {
  const bytesPerElem = KV_CACHE_BYTES_PER_ELEM[kvCacheQuant];
  // 2 tensors (K and V) * layers * kvHeads * headDim * contextLength * bytesPerElem
  return (2 * layers * kvHeads * headDim * contextLength * bytesPerElem) / 1024 ** 3;
}

/**
 * Deterministic VRAM, system RAM, KV-cache, and offload calculator for local GGUF / llama.cpp inference.
 */
export function calculateHardwareFit(rawInput: HardwareFitInput): HardwareFitReport {
  const input = hardwareFitInputSchema.parse(rawInput);
  const preset = input.preset ? MODEL_PRESETS[input.preset] : undefined;

  if (!preset && input.totalParamsB === undefined) {
    throw new Error("Provide either a built-in `preset` or a custom `totalParamsB` value.");
  }

  const totalParamsB = input.totalParamsB ?? preset!.totalParamsB;
  const rawActiveParamsB = input.activeParamsB ?? preset?.activeParamsB ?? totalParamsB;
  if (rawActiveParamsB > totalParamsB) {
    throw new Error(`activeParamsB (${rawActiveParamsB}) cannot exceed totalParamsB (${totalParamsB}).`);
  }
  const activeParamsB = rawActiveParamsB;
  const isMoe = activeParamsB < totalParamsB * 0.9;

  const quant: QuantFormat = input.quant ?? preset?.quant ?? "Q4_K_M";
  const bpw = QUANT_BPW[quant];
  const layers = input.layers ?? preset?.layers ?? estimateDefaultLayers(totalParamsB);
  const kvHeads = input.kvHeads ?? preset?.kvHeads ?? 8;
  const headDim = input.headDim ?? preset?.headDim ?? 128;
  const contextLength = input.contextLength ?? preset?.defaultContextLength ?? 8192;
  const kvCacheQuant: KvCacheQuant = input.kvCacheQuant ?? preset?.defaultKvCacheQuant ?? "q8_0";
  const visionMmprojGiB = input.visionMmprojGiB ?? preset?.visionMmprojGiB ?? 0;
  const overheadGiB = input.overheadGiB ?? 1.0;

  // Use measured GGUF weight size when preset is selected without parameter/quant overrides
  const useMeasured =
    preset?.measuredWeightsGiB !== undefined &&
    input.totalParamsB === undefined &&
    input.quant === undefined;

  const weightsGiB = useMeasured ? preset.measuredWeightsGiB! : estimateWeightsGiB(totalParamsB, quant);
  const kvCacheGiB = estimateKvCacheGiB(layers, kvHeads, headDim, contextLength, kvCacheQuant);
  const totalRequiredGiB = weightsGiB + kvCacheGiB + visionMmprojGiB + overheadGiB;

  // Active working set per token (for MoE, only active experts + non-streamed base + KV + overhead)
  const activeWeightsGiB = isMoe
    ? Math.max(weightsGiB * (activeParamsB / totalParamsB), weightsGiB * 0.2)
    : weightsGiB;
  const activeWorkingSetGiB = activeWeightsGiB + kvCacheGiB + visionMmprojGiB + overheadGiB;

  const osReserveRamGiB = Math.min(4.0, input.ramGb * 0.2);
  const usableRamGiB = Math.max(0, input.ramGb - osReserveRamGiB);
  const combinedUsableGiB = input.vramGb + usableRamGiB;

  const supportsLazyPle = Boolean(preset?.supportsLazyPle);
  const pleStreamableGiB = preset?.pleStreamableGiB ?? 0;

  let fitMode: FitMode;
  let fitsFullyInVram = false;
  let needsLazyMode = false;
  let gpuLayers = 0;
  let vramUsedGiB = 0;
  let ramUsedGiB = 0;
  let nvmeStreamGiB = 0;

  if (input.vramGb > 0 && totalRequiredGiB <= input.vramGb) {
    fitMode = "full_vram";
    fitsFullyInVram = true;
    gpuLayers = layers;
    vramUsedGiB = totalRequiredGiB;
    ramUsedGiB = 0;
    nvmeStreamGiB = 0;
  } else if (input.vramGb <= 0) {
    if (totalRequiredGiB <= usableRamGiB) {
      fitMode = "cpu_only";
      ramUsedGiB = totalRequiredGiB;
    } else if (activeWorkingSetGiB <= usableRamGiB && (isMoe || supportsLazyPle)) {
      fitMode = "lazy_nvme_offload";
      needsLazyMode = true;
      ramUsedGiB = Math.min(usableRamGiB, totalRequiredGiB - pleStreamableGiB);
      nvmeStreamGiB = Math.max(0, totalRequiredGiB - ramUsedGiB);
    } else {
      fitMode = "insufficient";
      ramUsedGiB = usableRamGiB;
      nvmeStreamGiB = Math.max(0, totalRequiredGiB - usableRamGiB);
    }
  } else {
    // GPU present, but totalRequiredGiB > vramGb
    const nonWeightVramGiB = kvCacheGiB + visionMmprojGiB + overheadGiB;
    const vramAvailableForWeights = Math.max(0, input.vramGb - nonWeightVramGiB);
    const weightShareOnGpu = weightsGiB > 0 ? Math.min(1, vramAvailableForWeights / weightsGiB) : 1;
    gpuLayers = Math.max(0, Math.min(layers, Math.floor(layers * weightShareOnGpu)));

    const gpuWeightsGiB = weightsGiB * (gpuLayers / layers);
    vramUsedGiB = Math.min(input.vramGb, nonWeightVramGiB + gpuWeightsGiB);
    const spillGiB = Math.max(0, totalRequiredGiB - vramUsedGiB);

    // Determine whether hybrid RAM offload is comfortable or lazy NVMe offload is required
    if (supportsLazyPle && (spillGiB > usableRamGiB * 0.45 || spillGiB >= pleStreamableGiB)) {
      // Models with large PLE tables benefit dramatically from lazy NVMe streaming when spilled weights exceed PLE size
      fitMode = spillGiB <= usableRamGiB ? "hybrid_vram_ram" : "lazy_nvme_offload";
      needsLazyMode = true;
      nvmeStreamGiB = Math.min(pleStreamableGiB, spillGiB);
      ramUsedGiB = Math.max(0, spillGiB - nvmeStreamGiB);
      if (ramUsedGiB > usableRamGiB) {
        fitMode = "lazy_nvme_offload";
        nvmeStreamGiB = Math.max(nvmeStreamableFallback(spillGiB, usableRamGiB), nvmeStreamGiB);
        ramUsedGiB = Math.min(usableRamGiB, spillGiB - nvmeStreamGiB);
      }
    } else if (spillGiB <= usableRamGiB) {
      fitMode = "hybrid_vram_ram";
      ramUsedGiB = spillGiB;
    } else if (activeWorkingSetGiB <= combinedUsableGiB && (isMoe || totalRequiredGiB <= input.vramGb + input.ramGb * 1.15)) {
      fitMode = "lazy_nvme_offload";
      needsLazyMode = true;
      ramUsedGiB = usableRamGiB;
      nvmeStreamGiB = Math.max(0, spillGiB - usableRamGiB);
    } else {
      fitMode = "insufficient";
      needsLazyMode = true;
      ramUsedGiB = usableRamGiB;
      nvmeStreamGiB = Math.max(0, spillGiB - usableRamGiB);
    }
  }

  const gpuLayerFraction = layers > 0 ? gpuLayers / layers : 0;
  const { speedTier, summary } = classifySpeed({
    fitMode,
    isMoe,
    activeParamsB,
    totalParamsB,
    gpuLayerFraction,
    kvFitsInVram: input.vramGb >= kvCacheGiB + overheadGiB,
    needsLazyMode
  });

  const modelFile = preset?.ggufFilename ?? `${(input.modelName ?? `model-${totalParamsB}b`).replace(/\s+/g, "-")}-${quant}.gguf`;
  const flags: string[] = [
    "-m",
    modelFile,
    "--ctx-size",
    String(contextLength),
    "-ngl",
    fitsFullyInVram ? "99" : String(gpuLayers)
  ];

  if (kvCacheQuant !== "f16") {
    flags.push("-fa", "on", "--cache-type-k", kvCacheQuant, "--cache-type-v", kvCacheQuant);
  } else {
    flags.push("-fa", "on");
  }

  if (visionMmprojGiB > 0) {
    flags.push("--mmproj", "mmproj-BF16.gguf");
  }

  if (needsLazyMode) {
    flags.push("--load-mode", "none", "--lazy-mode", "on");
  }

  if (isMoe && !fitsFullyInVram && input.vramGb > 0) {
    flags.push("-ot", "exps=CPU");
  }

  flags.push("--host", "127.0.0.1", "--port", "8081");

  const recommendations: string[] = [];
  if (fitsFullyInVram) {
    recommendations.push(
      `Fits 100% in ${input.vramGb} GB VRAM with ${round2(input.vramGb - totalRequiredGiB)} GiB headroom.`
    );
  } else if (fitMode === "hybrid_vram_ram") {
    recommendations.push(
      `Offload ${gpuLayers}/${layers} layers to GPU (${round2(vramUsedGiB)} GiB VRAM) and keep ${round2(ramUsedGiB)} GiB in system RAM.`
    );
    if (needsLazyMode) {
      recommendations.push(
        "Enable `--load-mode none --lazy-mode on` to stream cold per-layer embeddings off NVMe and cut resident RAM usage significantly."
      );
    }
  } else if (fitMode === "lazy_nvme_offload") {
    recommendations.push(
      `Exceeds combined usable VRAM+RAM (${round2(combinedUsableGiB)} GiB); requires NVMe SSD streaming via \`--load-mode none --lazy-mode on\` (~${round2(nvmeStreamGiB)} GiB streamed).`
    );
  } else if (fitMode === "cpu_only") {
    recommendations.push("No GPU VRAM provided; running fully in system RAM on CPU threads.");
  } else {
    recommendations.push(
      `Total memory requirement (${round2(totalRequiredGiB)} GiB) exceeds combined usable VRAM+RAM (${round2(combinedUsableGiB)} GiB). Use a smaller quantization (e.g. IQ4_XS or 2bit), shorter context, or a smaller model.`
    );
  }

  if (!fitsFullyInVram && kvCacheQuant === "f16") {
    const q8Kv = estimateKvCacheGiB(layers, kvHeads, headDim, contextLength, "q8_0");
    recommendations.push(
      `Switching KV cache from f16 (${round2(kvCacheGiB)} GiB) to q8_0 saves ${round2(kvCacheGiB - q8Kv)} GiB of VRAM with minimal quality impact.`
    );
  }
  if (input.vramGb > 0 && kvCacheGiB + overheadGiB > input.vramGb) {
    recommendations.push(
      `KV cache (${round2(kvCacheGiB)} GiB) + overhead (${round2(overheadGiB)} GiB) alone exceeds GPU VRAM (${input.vramGb} GB). Lower --ctx-size or use q4_0 KV cache.`
    );
  }
  if (preset?.notes) {
    recommendations.push(preset.notes);
  }

  return {
    model: {
      presetId: preset?.id ?? null,
      label: input.modelName ?? preset?.label ?? `Custom ${totalParamsB}B${isMoe ? ` (A${activeParamsB}B MoE)` : ""} ${quant}`,
      architecture: isMoe ? "moe" : "dense",
      totalParamsB: round2(totalParamsB),
      activeParamsB: round2(activeParamsB),
      quant,
      bitsPerWeight: bpw,
      contextLength,
      kvCacheQuant,
      layers,
      kvHeads,
      headDim
    },
    hardware: {
      vramGb: round2(input.vramGb),
      ramGb: round2(input.ramGb),
      osReserveRamGiB: round2(osReserveRamGiB),
      usableRamGiB: round2(usableRamGiB),
      combinedUsableGiB: round2(combinedUsableGiB)
    },
    memoryBreakdownGiB: {
      weightsGiB: round2(weightsGiB),
      kvCacheGiB: round2(kvCacheGiB),
      visionMmprojGiB: round2(visionMmprojGiB),
      overheadGiB: round2(overheadGiB),
      totalRequiredGiB: round2(totalRequiredGiB),
      activeWorkingSetGiB: round2(activeWorkingSetGiB)
    },
    placement: {
      fitMode,
      fitsFullyInVram,
      needsLazyMode,
      gpuLayers,
      totalLayers: layers,
      vramUsedGiB: round2(vramUsedGiB),
      ramUsedGiB: round2(ramUsedGiB),
      nvmeStreamGiB: round2(nvmeStreamGiB),
      vramHeadroomGiB: round2(input.vramGb - totalRequiredGiB)
    },
    performance: {
      speedTier,
      summary
    },
    llamaServer: {
      flags,
      command: `llama-server ${flags.map((f) => (f.includes(" ") ? `"${f}"` : f)).join(" ")}`
    },
    recommendations
  };
}

function nvmeStreamableFallback(spillGiB: number, usableRamGiB: number): number {
  return Math.max(0, spillGiB - usableRamGiB);
}

function classifySpeed(params: {
  fitMode: FitMode;
  isMoe: boolean;
  activeParamsB: number;
  totalParamsB: number;
  gpuLayerFraction: number;
  kvFitsInVram: boolean;
  needsLazyMode: boolean;
}): { speedTier: SpeedTier; summary: string } {
  const { fitMode, isMoe, activeParamsB, totalParamsB, gpuLayerFraction, kvFitsInVram, needsLazyMode } = params;

  if (fitMode === "full_vram") {
    if (activeParamsB <= 10) {
      return {
        speedTier: "blazing",
        summary: `Full VRAM fit with ${activeParamsB}B active params: GPU memory-bandwidth bound at maximum interactive speed.`
      };
    }
    if (activeParamsB <= 32) {
      return {
        speedTier: "fast",
        summary: `Full VRAM fit with ${activeParamsB}B active params: fast interactive generation and prompt prefill.`
      };
    }
    return {
      speedTier: "usable",
      summary: `Full VRAM fit with large ${activeParamsB}B dense weights: steady GPU-bound speed.`
    };
  }

  if (fitMode === "hybrid_vram_ram") {
    if (isMoe && activeParamsB <= 5 && kvFitsInVram) {
      return {
        speedTier: "fast",
        summary: `MoE hybrid (${activeParamsB}B active / ${totalParamsB}B total): KV cache & attention stay on GPU while sparse experts run on RAM${needsLazyMode ? " with NVMe lazy PLE streaming" : ""}.`
      };
    }
    if (gpuLayerFraction >= 0.5 && kvFitsInVram) {
      return {
        speedTier: "usable",
        summary: `Hybrid GPU/RAM offload (${Math.round(gpuLayerFraction * 100)}% layers on GPU): usable interactive decode; RAM bandwidth limits offloaded layers.`
      };
    }
    return {
      speedTier: "slow",
      summary: `Heavy RAM offload (${Math.round(gpuLayerFraction * 100)}% layers on GPU): PCIe/RAM memory bandwidth will throttle token generation.`
    };
  }

  if (fitMode === "lazy_nvme_offload") {
    if (isMoe && activeParamsB <= 6 && kvFitsInVram) {
      return {
        speedTier: "usable",
        summary: `MoE lazy NVMe offload (${activeParamsB}B active): usable speed on fast Gen4 NVMe SSD when KV cache stays in VRAM.`
      };
    }
    return {
      speedTier: "very_slow",
      summary: "Heavy SSD paging required; expect multi-second latency per token unless model size or context is reduced."
    };
  }

  if (fitMode === "cpu_only") {
    if (activeParamsB <= 8) {
      return {
        speedTier: "usable",
        summary: `CPU-only execution with ${activeParamsB}B active params: usable on multi-channel DDR4/DDR5.`
      };
    }
    return {
      speedTier: activeParamsB <= 16 ? "slow" : "very_slow",
      summary: `CPU-only execution with ${activeParamsB}B active params: limited by system RAM bandwidth.`
    };
  }

  return {
    speedTier: "very_slow",
    summary: "Insufficient combined VRAM + RAM; model will swap heavily or fail to allocate."
  };
}
