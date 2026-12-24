import {
  analysisArgs,
  filmFault,
  joinArgs,
  listOf,
  pictureSegment,
  readAnalysis,
  segmentArgs,
  soundSegment,
} from './film-graphs';

const graphOf = (args: string[]) => args[args.indexOf('-filter_complex') + 1]!;

describe('the arguments of ffmpeg', () => {
  const part = { first: 6, end: 54, gainDb: -1.25, hasSound: true };
  const size = { width: 720, height: 1280 };

  it('cut picture and sound at the same place, written as numbers', () => {
    const args = segmentArgs('source', 2, { fit: 'COVER' }, part, size);
    const graph = graphOf(args);
    expect(graph).toContain('trim=start_frame=6:end_frame=54');
    expect(graph).toContain('atrim=start_sample=12000:end_sample=108000');
    expect(graph).toContain('volume=-1.25dB');
    expect(graph).toContain('apad=whole_len=96000,atrim=end_sample=96000');
    expect(graph).toContain('afade=t=out:ss=94080:ns=1920:curve=qsin');
    expect(graph).toContain('force_original_aspect_ratio=increase');
    expect(graph).toContain('crop=720:1280');
    expect(args).toEqual(expect.arrayContaining(['-frames:v', '48', '-maxrate', '12M', '-bufsize', '24M']));
    expect(args).toEqual(expect.arrayContaining(['v003.mp4', 'a003.wav', '-protocol_whitelist']));
  });

  it('put bars around another shape, and silence of the exact length under a take without sound', () => {
    const graph = graphOf(segmentArgs('source', 0, { fit: 'PAD' }, { ...part, hasSound: false }, size));
    expect(graph).toContain('pad=720:1280:(ow-iw)/2:(oh-ih)/2:black');
    expect(graph).toContain('anullsrc=r=48000:cl=stereo,atrim=end_sample=96000[a]');
    expect(graph).not.toContain('[0:a:0]');
    expect(graphOf(analysisArgs('source', false))).not.toContain('ebur128');
  });

  it('join without encoding the picture again, and without a loudness filter for a silent film', () => {
    const args = joinArgs('v.txt', 247, null);
    expect(args.join(' ')).toContain('-c:v copy');
    expect(args[args.indexOf('-af') + 1]).toBe(
      'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_len=494000,atrim=end_sample=494000',
    );
    expect(args[args.indexOf('-bsf:v') + 1]).toBe(
      'setts=pts=round(PTS/512)*512:dts=round(DTS/512)*512:duration=512',
    );
    expect(joinArgs('v.txt', 247, 'loudnorm=I=-16').join(' ')).toContain('loudnorm=I=-16,aresample');
    expect(listOf([pictureSegment(0), soundSegment(11)])).toBe("file 'v001.mp4'\nfile 'a012.wav'\n");
  });
});

describe('the answers of ffmpeg', () => {
  const lines = (key: string, values: (string | number)[]) =>
    values.map((value, index) => `frame:${index} pts:${index} pts_time:0\nlavfi.${key}=${value}\n`).join('');
  const summary = (lufs: string, peak: string) =>
    `[Parsed_ebur128_9 @ 0] Summary:\n\n  Integrated loudness:\n    I:         ${lufs} LUFS\n    Threshold: -31.8 LUFS\n\n  True peak:\n    Peak:      ${peak} dBFS\n`;

  it('are read in frames, also at the end of the file where the filters stop early', () => {
    const light = [16, 16, 16, ...Array<number>(18).fill(120), 16, 16, 16];
    const log = [
      '[Parsed_freezedetect_4 @ 0] lavfi.freezedetect.freeze_start: 0',
      '[Parsed_blackdetect_3 @ 0] black_start:0 black_end:0.125 black_duration:0.125',
      '[Parsed_freezedetect_4 @ 0] lavfi.freezedetect.freeze_duration: 0.125',
      '[Parsed_freezedetect_4 @ 0] lavfi.freezedetect.freeze_end: 0.125',
      '[Parsed_freezedetect_4 @ 0] lavfi.freezedetect.freeze_start: 0.875',
      summary('-24.5', '-22.9'),
      '[Parsed_blackdetect_3 @ 0] black_start:0.875 black_end:0.958333 black_duration:0.083333',
    ].join('\n');
    const sound = ['-inf', 'nan', -40.5, ...Array<number>(21).fill(-24), -73];
    expect(
      readAnalysis(log, lines('signalstats.YAVG', light), lines('astats.Overall.RMS_level', sound)),
    ).toEqual({
      frames: 24,
      light,
      // The picture decides: the last line of the sound has no frame.
      sound: [-Infinity, -Infinity, -40.5, ...Array<number>(21).fill(-24)],
      black: [
        { from: 0, to: 3 },
        { from: 21, to: 24 },
      ],
      still: [
        { from: 0, to: 3 },
        { from: 21, to: 24 },
      ],
      lufs: -24.5,
      peakDb: -22.9,
    });
  });

  it('do not take the first bright frame behind the black ones away', () => {
    const light = [...Array<number>(20).fill(120), 16, 16, 16, 90];
    const log = 'black_start:0.833333 black_end:0.958333 black_duration:0.125';
    expect(readAnalysis(log, lines('signalstats.YAVG', light), null).black).toEqual([{ from: 20, to: 23 }]);
  });

  it('say that nothing was heard', () => {
    const read = (log: string, sound: string | null) =>
      readAnalysis(log, lines('signalstats.YAVG', [100]), sound);
    expect(read(summary('-70.0', '-inf'), '')).toMatchObject({ lufs: null, peakDb: null, sound: [] });
    expect(read('', null)).toMatchObject({ lufs: null, peakDb: null, sound: null });
  });

  it('are compared with the plan', () => {
    const answer = (patch: object = {}, sound: object = {}) => ({
      streams: [
        {
          codec_type: 'video',
          width: 720,
          height: 1280,
          start_time: '0.000000',
          nb_read_packets: '247',
          ...patch,
        },
        { codec_type: 'audio', start_time: '0.000000', nb_read_packets: '300', ...sound },
      ],
    });
    const plan = { frames: 247, width: 720, height: 1280 };
    expect(filmFault(answer(), plan)).toBeNull();
    expect(filmFault(answer({ nb_read_packets: '246' }), plan)).toContain('246 frames instead of 247');
    expect(filmFault(answer({ width: 480 }), plan)).toContain('480x1280');
    expect(filmFault(answer({}, { start_time: '0.021' }), plan)).toContain('start together');
    expect(filmFault({}, plan)).toContain('no picture');
  });
});
