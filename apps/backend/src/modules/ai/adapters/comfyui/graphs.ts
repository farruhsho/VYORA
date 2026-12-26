/**
 * Pure ComfyUI API-format graph builders (spec 9.6), ported from the lab clients that made the measured takes:
 * vyora-lab kit-cinematic/scripts/comfy_client.py (`g_klein`, `g_wan5b`) and tools-series/wan_fast.py (`clip`: LongLive
 * LoRAs, cfg 1 → zeroed negative, t2v without a start image). Only core ComfyUI nodes. No I/O here: input images arrive as
 * names that `/upload/image` returned.
 *
 * Differences from the lab, on purpose:
 *  - the video ends in CreateVideo (fps 24) → SaveVideo (mp4, h264), so ComfyUI writes one mp4 instead of PNG frames
 *    that the lab encoded with ffmpeg (CRF 14, the same quality is asked of SaveVideo);
 *  - VAEDecodeTiled uses tile 512 (the spec recipe) instead of the lab's 256.
 */
import { createHash } from 'node:crypto';

export type ComfyInputValue = string | number | boolean | [string, number] | null;
export interface ComfyNode {
  class_type: string;
  inputs: Record<string, ComfyInputValue>;
}
export type ComfyGraph = Record<string, ComfyNode>;

export type ModelLoader = 'UNETLoader' | 'CLIPLoader' | 'VAELoader' | 'LoraLoaderModelOnly';

/** A model file a graph loads: the loader node class, its input name and the file name ComfyUI lists for it. */
export interface ModelFileRef {
  loader: ModelLoader;
  input: 'unet_name' | 'clip_name' | 'vae_name' | 'lora_name';
  name: string;
}

export interface BuiltGraph {
  graph: ComfyGraph;
  modelFiles: ModelFileRef[];
  /** sha256 of the canonical graph JSON. */
  graphHash: string;
}

/** Output folder prefix inside ComfyUI's output directory. */
export const OUTPUT_PREFIX = 'dastovia';

// ---- model files ----------------------------------------------------------------------------------

export const KLEIN_FILES = {
  unet: 'flux-2-klein-4b-fp8.safetensors',
  textEncoder: 'qwen_3_4b_fp8_mixed.safetensors',
  vae: 'flux2-vae.safetensors',
} as const;

export const WAN5B_FILES = {
  unet: 'wan2.2_ti2v_5B_fp16.safetensors',
  textEncoder: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  vae: 'wan2.2_vae.safetensors',
  loraFew: 'longlive_plug_wan22_5b_few-step_comfy.safetensors',
  loraCfg: 'longlive_plug_wan22_5b_cfg_comfy.safetensors',
} as const;

/** The negative of wan_fast.py (only used when cfg > 1: at cfg 1 the negative is zeroed). */
export const WAN_NEGATIVE =
  'static, frozen, motionless, posing, standing still, slow motion, morphing face, distorted face, deformed hands, extra fingers, extra limbs, ' +
  'cartoon, illustration, 3d render, oversaturated, overexposed, blurry, low quality, subtitles, text, watermark, flickering';

// ---- helpers --------------------------------------------------------------------------------------

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashGraph(graph: ComfyGraph): string {
  return createHash('sha256').update(canonical(graph)).digest('hex');
}

function built(graph: ComfyGraph, modelFiles: ModelFileRef[]): BuiltGraph {
  return { graph, modelFiles, graphHash: hashGraph(graph) };
}

// ---- FLUX.2 klein 4B (keys) -----------------------------------------------------------------------

export interface KleinParams {
  prompt: string;
  /** Uploaded input image names, at most 3. */
  refs: string[];
  w: number;
  h: number;
  seed: number;
  steps?: number;
  /** Megapixels each reference is scaled to (lab: 1.0). */
  refMegapixels?: number;
}

/** `g_klein` of comfy_client.py: text → optional ReferenceLatent chain → SamplerCustomAdvanced → SaveImage. */
export function buildKlein(p: KleinParams): BuiltGraph {
  const { w, h } = p;
  const steps = p.steps ?? 4;
  const g: ComfyGraph = {
    te: {
      class_type: 'CLIPLoader',
      inputs: { clip_name: KLEIN_FILES.textEncoder, type: 'flux2', device: 'default' },
    },
    pos: { class_type: 'CLIPTextEncode', inputs: { clip: ['te', 0], text: p.prompt } },
    unet: { class_type: 'UNETLoader', inputs: { unet_name: KLEIN_FILES.unet, weight_dtype: 'default' } },
    vae: { class_type: 'VAELoader', inputs: { vae_name: KLEIN_FILES.vae } },
    lat: { class_type: 'EmptyFlux2LatentImage', inputs: { width: w, height: h, batch_size: 1 } },
    noise: { class_type: 'RandomNoise', inputs: { noise_seed: p.seed } },
    sampler: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    sched: { class_type: 'Flux2Scheduler', inputs: { steps, width: w, height: h } },
  };
  let cond: [string, number] = ['pos', 0];
  p.refs.forEach((name, i) => {
    g[`img${i}`] = { class_type: 'LoadImage', inputs: { image: name } };
    g[`sc${i}`] = {
      class_type: 'ImageScaleToTotalPixels',
      inputs: {
        image: [`img${i}`, 0],
        upscale_method: 'lanczos',
        megapixels: p.refMegapixels ?? 1.0,
        resolution_steps: 16,
      },
    };
    g[`enc${i}`] = { class_type: 'VAEEncode', inputs: { pixels: [`sc${i}`, 0], vae: ['vae', 0] } };
    g[`ref${i}`] = { class_type: 'ReferenceLatent', inputs: { conditioning: cond, latent: [`enc${i}`, 0] } };
    cond = [`ref${i}`, 0];
  });
  g.guide = { class_type: 'BasicGuider', inputs: { model: ['unet', 0], conditioning: cond } };
  g.samp = {
    class_type: 'SamplerCustomAdvanced',
    inputs: {
      noise: ['noise', 0],
      guider: ['guide', 0],
      sampler: ['sampler', 0],
      sigmas: ['sched', 0],
      latent_image: ['lat', 0],
    },
  };
  g.dec = { class_type: 'VAEDecode', inputs: { samples: ['samp', 0], vae: ['vae', 0] } };
  g.save = {
    class_type: 'SaveImage',
    inputs: { images: ['dec', 0], filename_prefix: `${OUTPUT_PREFIX}/key` },
  };
  return built(g, [
    { loader: 'UNETLoader', input: 'unet_name', name: KLEIN_FILES.unet },
    { loader: 'CLIPLoader', input: 'clip_name', name: KLEIN_FILES.textEncoder },
    { loader: 'VAELoader', input: 'vae_name', name: KLEIN_FILES.vae },
  ]);
}

// ---- Wan 2.2 TI2V-5B + LongLive (takes) -----------------------------------------------------------

export interface Wan5bParams {
  prompt: string;
  /** Uploaded start image name; null = text to video. */
  startImage: string | null;
  seed: number;
  w?: number;
  h?: number;
  /** 4k+1. */
  frames?: number;
  steps?: number;
  cfg?: number;
  shift?: number;
  /** LongLive-Plug few-step LoRA strength; 0 leaves it out. */
  loraFew?: number;
  /** LongLive-Plug CFG LoRA strength; 0 leaves it out. */
  loraCfg?: number;
  tile?: number;
  fps?: number;
  negative?: string;
  sampler?: string;
  scheduler?: string;
  weightDtype?: string;
  /** H.264 CRF of SaveVideo (the lab encoded at 14). */
  crf?: number;
}

export const WAN5B_DEFAULTS = {
  w: 704,
  h: 1280,
  frames: 73,
  steps: 4,
  cfg: 1,
  shift: 5,
  loraFew: 1,
  loraCfg: 0.5,
  tile: 512,
  fps: 24,
  sampler: 'euler',
  scheduler: 'simple',
  weightDtype: 'fp8_e4m3fn',
  crf: 14,
} as const;

/** `clip()` of wan_fast.py on top of `g_wan5b` of comfy_client.py, ending in CreateVideo → SaveVideo (mp4, h264). */
export function buildWan5b(p: Wan5bParams): BuiltGraph {
  const o = { ...WAN5B_DEFAULTS, ...stripUndefined(p) };
  const g: ComfyGraph = {
    te: {
      class_type: 'CLIPLoader',
      inputs: { clip_name: WAN5B_FILES.textEncoder, type: 'wan', device: 'default' },
    },
    pos: { class_type: 'CLIPTextEncode', inputs: { clip: ['te', 0], text: p.prompt } },
    neg:
      o.cfg === 1
        ? { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['pos', 0] } }
        : { class_type: 'CLIPTextEncode', inputs: { clip: ['te', 0], text: p.negative ?? WAN_NEGATIVE } },
    unet: { class_type: 'UNETLoader', inputs: { unet_name: WAN5B_FILES.unet, weight_dtype: o.weightDtype } },
  };
  const files: ModelFileRef[] = [
    { loader: 'UNETLoader', input: 'unet_name', name: WAN5B_FILES.unet },
    { loader: 'CLIPLoader', input: 'clip_name', name: WAN5B_FILES.textEncoder },
    { loader: 'VAELoader', input: 'vae_name', name: WAN5B_FILES.vae },
  ];
  let model: [string, number] = ['unet', 0];
  for (const [id, strength, name] of [
    ['l1', o.loraFew, WAN5B_FILES.loraFew],
    ['l2', o.loraCfg, WAN5B_FILES.loraCfg],
  ] as const) {
    if (!strength) continue;
    g[id] = {
      class_type: 'LoraLoaderModelOnly',
      inputs: { model, lora_name: name, strength_model: strength },
    };
    model = [id, 0];
    files.push({ loader: 'LoraLoaderModelOnly', input: 'lora_name', name });
  }
  g.ms = { class_type: 'ModelSamplingSD3', inputs: { model, shift: o.shift } };
  g.vae = { class_type: 'VAELoader', inputs: { vae_name: WAN5B_FILES.vae } };
  const lat: ComfyNode = {
    class_type: 'Wan22ImageToVideoLatent',
    inputs: { vae: ['vae', 0], width: o.w, height: o.h, length: o.frames, batch_size: 1 },
  };
  if (p.startImage) {
    g.img = { class_type: 'LoadImage', inputs: { image: p.startImage } };
    g.scale = {
      class_type: 'ImageScale',
      inputs: { image: ['img', 0], upscale_method: 'lanczos', width: o.w, height: o.h, crop: 'center' },
    };
    lat.inputs.start_image = ['scale', 0];
  }
  g.lat = lat;
  g.ks = {
    class_type: 'KSampler',
    inputs: {
      model: ['ms', 0],
      positive: ['pos', 0],
      negative: ['neg', 0],
      latent_image: ['lat', 0],
      seed: p.seed,
      steps: o.steps,
      cfg: o.cfg,
      sampler_name: o.sampler,
      scheduler: o.scheduler,
      denoise: 1.0,
    },
  };
  g.dec = {
    class_type: 'VAEDecodeTiled',
    inputs: {
      samples: ['ks', 0],
      vae: ['vae', 0],
      tile_size: o.tile,
      overlap: 64,
      temporal_size: 32,
      temporal_overlap: 8,
    },
  };
  g.cv = { class_type: 'CreateVideo', inputs: { images: ['dec', 0], fps: o.fps } };
  // SaveVideo's format and codec are nested dynamic combos; the API names them with dotted paths.
  g.save = {
    class_type: 'SaveVideo',
    inputs: {
      video: ['cv', 0],
      filename_prefix: `${OUTPUT_PREFIX}/take`,
      format: 'mp4',
      'format.codec': 'h264',
      'format.codec.encoding': 're-encode',
      'format.codec.encoding.crf': o.crf,
    },
  };
  return built(g, files);
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---- reading a graph back (for the poll result) ---------------------------------------------------

export interface GraphFacts {
  kind: 'VIDEO' | 'IMAGE';
  width: number | null;
  height: number | null;
  frames: number | null;
  fps: number | null;
  seed: number | null;
  steps: number | null;
  cfg: number | null;
  shift: number | null;
  modelFiles: string[];
  loras: { name: string; strength: number }[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** What a graph made: read from the graph ComfyUI stored with the prompt (history item `prompt[2]`). */
export function describeGraph(graph: unknown): GraphFacts {
  const g = (graph && typeof graph === 'object' ? graph : {}) as Record<string, Partial<ComfyNode>>;
  const nodes = Object.values(g).filter((n): n is ComfyNode => !!n && typeof n.class_type === 'string');
  const byClass = (c: string) => nodes.find((n) => n.class_type === c);
  const video = !!byClass('SaveVideo') || !!byClass('CreateVideo');
  const lat = byClass('Wan22ImageToVideoLatent') ?? byClass('EmptyFlux2LatentImage');
  const ks = byClass('KSampler');
  const files: string[] = [];
  const loras: { name: string; strength: number }[] = [];
  for (const n of nodes) {
    for (const key of ['unet_name', 'clip_name', 'vae_name', 'lora_name']) {
      const v = n.inputs?.[key];
      if (typeof v === 'string') files.push(v);
    }
    if (n.class_type === 'LoraLoaderModelOnly' && typeof n.inputs.lora_name === 'string') {
      loras.push({ name: n.inputs.lora_name, strength: num(n.inputs.strength_model) ?? 0 });
    }
  }
  return {
    kind: video ? 'VIDEO' : 'IMAGE',
    width: num(lat?.inputs.width),
    height: num(lat?.inputs.height),
    frames: video ? num(lat?.inputs.length) : null,
    fps: video ? num(byClass('CreateVideo')?.inputs.fps) : null,
    seed: num(ks?.inputs.seed) ?? num(byClass('RandomNoise')?.inputs.noise_seed),
    steps: num(ks?.inputs.steps) ?? num(byClass('Flux2Scheduler')?.inputs.steps),
    cfg: num(ks?.inputs.cfg),
    shift: num(byClass('ModelSamplingSD3')?.inputs.shift),
    modelFiles: files,
    loras,
  };
}

/** The model files of one graph, or of every supported graph (for `configured()` and `test()`). */
export function requiredModelFiles(kind?: 'klein' | 'wan5b'): ModelFileRef[] {
  const all = [
    ...(kind === 'wan5b' ? [] : buildKlein({ prompt: '', refs: [], w: 64, h: 64, seed: 0 }).modelFiles),
    ...(kind === 'klein' ? [] : buildWan5b({ prompt: '', startImage: null, seed: 0 }).modelFiles),
  ];
  const seen = new Set<string>();
  return all.filter((f) => {
    const k = `${f.loader}:${f.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
