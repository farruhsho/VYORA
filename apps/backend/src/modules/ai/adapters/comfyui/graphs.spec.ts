import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RECIPE, isValidFrameCount } from '@platform/contracts/dist/video-studio';
import {
  KLEIN_FILES,
  WAN5B_FILES,
  buildKlein,
  buildWan5b,
  describeGraph,
  hashGraph,
  requiredModelFiles,
  type ComfyGraph,
} from './graphs';

/** The graphs the lab exported from comfy_client.py (vyora-lab kit-cinematic/workflows), copied here. */
const fixture = (name: string): ComfyGraph =>
  JSON.parse(readFileSync(join(__dirname, '__fixtures__', name), 'utf8')) as ComfyGraph;

const withPrefix = (g: ComfyGraph, prefix: string): ComfyGraph => ({
  ...g,
  save: { ...g.save!, inputs: { ...g.save!.inputs, filename_prefix: prefix } },
});

describe('buildKlein (FLUX.2 klein 4B keys)', () => {
  it.each([
    ['flux2_klein4b_t2i_1088x1920.json', []],
    ['flux2_klein4b_ref1_1088x1920.json', ['REF_1.png']],
    ['flux2_klein4b_ref2_1088x1920.json', ['REF_1.png', 'REF_2.png']],
  ])('matches the lab export %s node for node', (file, refs) => {
    const lab = fixture(file);
    const { graph } = buildKlein({ prompt: String(lab.pos!.inputs.text), refs, w: 1088, h: 1920, seed: 1 });
    expect(graph).toEqual(withPrefix(lab, 'dastovia/key'));
  });

  it('chains the references through ReferenceLatent into the guider and lists its model files', () => {
    const { graph, modelFiles } = buildKlein({
      prompt: 'p',
      refs: ['a.png', 'b.png', 'c.png'],
      w: 704,
      h: 1280,
      seed: 7,
    });
    expect(graph.ref0!.inputs.conditioning).toEqual(['pos', 0]);
    expect(graph.ref1!.inputs.conditioning).toEqual(['ref0', 0]);
    expect(graph.ref2!.inputs.conditioning).toEqual(['ref1', 0]);
    expect(graph.guide!.inputs.conditioning).toEqual(['ref2', 0]);
    expect(graph.noise!.inputs.noise_seed).toBe(7);
    expect(graph.sched!.inputs).toEqual({ steps: 4, width: 704, height: 1280 });
    expect(modelFiles.map((f) => f.name).sort()).toEqual(Object.values(KLEIN_FILES).sort());
  });
});

describe('buildWan5b (Wan 2.2 TI2V-5B + LongLive takes)', () => {
  it('with the old kit settings it is the lab export, ending in CreateVideo → SaveVideo instead of PNG frames', () => {
    const lab = fixture('wan22_ti2v5b_i2v_704x1280_121f.json');
    const { graph } = buildWan5b({
      prompt: 'PROMPT',
      startImage: 'START.png',
      seed: 1,
      frames: 121,
      steps: 20,
      cfg: 5,
      shift: 8,
      sampler: 'uni_pc',
      loraFew: 0,
      loraCfg: 0,
      tile: 256,
      negative: String(lab.neg!.inputs.text),
    });
    const { save: _labSave, ...labNodes } = lab;
    const { save, cv, ...ours } = graph;
    expect(ours).toEqual(labNodes);
    expect(cv).toEqual({ class_type: 'CreateVideo', inputs: { images: ['dec', 0], fps: 24 } });
    expect(save!.class_type).toBe('SaveVideo');
    expect(save!.inputs).toMatchObject({ video: ['cv', 0], format: 'mp4', 'format.codec': 'h264' });
  });

  it('applies the measured recipe deltas by default (4 steps, cfg 1, shift 5, LoRA 1.0/0.5, tile 512, 73 frames)', () => {
    const lab = fixture('wan22_ti2v5b_i2v_704x1280_121f.json');
    const { graph, modelFiles } = buildWan5b({
      prompt: 'She looks up.',
      startImage: 'dst_a_12345678.png',
      seed: 3,
    });
    // same wiring as the lab where the recipe does not change it
    for (const id of ['te', 'pos', 'vae', 'img', 'scale'])
      expect(graph[id]!.class_type).toBe(lab[id]!.class_type);
    expect(graph.unet!.inputs).toEqual(lab.unet!.inputs);
    // LongLive-Plug LoRAs between the UNet and ModelSamplingSD3 (wan_fast.py)
    expect(graph.l1).toEqual({
      class_type: 'LoraLoaderModelOnly',
      inputs: { model: ['unet', 0], lora_name: WAN5B_FILES.loraFew, strength_model: 1 },
    });
    expect(graph.l2!.inputs).toEqual({
      model: ['l1', 0],
      lora_name: WAN5B_FILES.loraCfg,
      strength_model: 0.5,
    });
    expect(graph.ms!.inputs).toEqual({ model: ['l2', 0], shift: 5 });
    // cfg 1: the negative is zeroed, as in wan_fast.py
    expect(graph.neg).toEqual({ class_type: 'ConditioningZeroOut', inputs: { conditioning: ['pos', 0] } });
    expect(graph.ks!.inputs).toMatchObject({
      seed: 3,
      steps: 4,
      cfg: 1,
      sampler_name: 'euler',
      scheduler: 'simple',
    });
    expect(graph.lat!.inputs).toMatchObject({
      width: 704,
      height: 1280,
      length: 73,
      start_image: ['scale', 0],
    });
    expect(graph.dec!.inputs).toMatchObject({
      tile_size: 512,
      overlap: 64,
      temporal_size: 32,
      temporal_overlap: 8,
    });
    expect(graph.cv!.inputs.fps).toBe(24);
    expect(graph.save!.inputs).toMatchObject({
      format: 'mp4',
      'format.codec': 'h264',
      filename_prefix: 'dastovia/take',
    });
    expect(modelFiles.map((f) => f.name).sort()).toEqual(Object.values(WAN5B_FILES).sort());
  });

  it('without a start image it is text to video (no LoadImage, no start_image)', () => {
    const { graph } = buildWan5b({ prompt: 'An empty hall.', startImage: null, seed: 1 });
    expect(graph.img).toBeUndefined();
    expect(graph.scale).toBeUndefined();
    expect(graph.lat!.inputs.start_image).toBeUndefined();
  });

  it('keeps a real negative only when cfg > 1, and drops a LoRA set to 0', () => {
    const { graph, modelFiles } = buildWan5b({
      prompt: 'p',
      startImage: null,
      seed: 1,
      cfg: 3,
      negative: 'blurry',
      loraCfg: 0,
    });
    expect(graph.neg).toEqual({ class_type: 'CLIPTextEncode', inputs: { clip: ['te', 0], text: 'blurry' } });
    expect(graph.l2).toBeUndefined();
    expect(graph.ms!.inputs.model).toEqual(['l1', 0]);
    expect(modelFiles.some((f) => f.name === WAN5B_FILES.loraCfg)).toBe(false);
  });

  it.each(
    RECIPE.sizes
      .filter((s) => s.id !== 'key')
      .flatMap((s) => RECIPE.frameOptions.map((f) => [s, f] as const)),
  )('every offered size and length is valid for Wan: %o', (size, option) => {
    const { graph } = buildWan5b({
      prompt: 'p',
      startImage: null,
      seed: 1,
      w: size.width,
      h: size.height,
      frames: option.frames,
    });
    const lat = graph.lat!.inputs;
    expect(Number(lat.width) % 32).toBe(0);
    expect(Number(lat.height) % 32).toBe(0);
    expect(isValidFrameCount(Number(lat.length))).toBe(true);
  });
});

describe('graph hash and facts', () => {
  it('hashes the canonical graph: stable for the same input, different for another seed', () => {
    const a = buildWan5b({ prompt: 'p', startImage: null, seed: 1 });
    const b = buildWan5b({ prompt: 'p', startImage: null, seed: 1 });
    const c = buildWan5b({ prompt: 'p', startImage: null, seed: 2 });
    expect(a.graphHash).toBe(b.graphHash);
    expect(a.graphHash).not.toBe(c.graphHash);
    expect(a.graphHash).toMatch(/^[0-9a-f]{64}$/);
    // key order does not change the hash
    const reordered = Object.fromEntries(Object.entries(a.graph).reverse()) as ComfyGraph;
    expect(hashGraph(reordered)).toBe(a.graphHash);
  });

  it('reads back what a graph makes', () => {
    const video = describeGraph(buildWan5b({ prompt: 'p', startImage: 'x.png', seed: 9, frames: 97 }).graph);
    expect(video).toMatchObject({
      kind: 'VIDEO',
      width: 704,
      height: 1280,
      frames: 97,
      fps: 24,
      seed: 9,
      steps: 4,
      cfg: 1,
      shift: 5,
    });
    expect(video.loras).toEqual([
      { name: WAN5B_FILES.loraFew, strength: 1 },
      { name: WAN5B_FILES.loraCfg, strength: 0.5 },
    ]);
    const key = describeGraph(buildKlein({ prompt: 'p', refs: ['a.png'], w: 1088, h: 1920, seed: 4 }).graph);
    expect(key).toMatchObject({
      kind: 'IMAGE',
      width: 1088,
      height: 1920,
      frames: null,
      fps: null,
      seed: 4,
      steps: 4,
    });
    expect(describeGraph(null)).toMatchObject({ kind: 'IMAGE', width: null, seed: null });
  });

  it('lists every model file both graphs need, once', () => {
    const names = requiredModelFiles().map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.sort()).toEqual([...Object.values(KLEIN_FILES), ...Object.values(WAN5B_FILES)].sort());
  });
});
