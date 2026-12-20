import LameGlobalFlags from './LameGlobalFlags.js';
/**
 * One encoder instance: owns the per-stream state of every LAME module.
 * CBR only, no VBR/Xing tag, no ID3, no bit reservoir, quality 3.
 */
export default class Lame {
    private readonly bs;
    private readonly psy;
    private readonly qupvt;
    private readonly enc;
    readonly gfp: LameGlobalFlags;
    constructor(channels: number, inSamplerate: number, kbps: number);
    private initParams;
    /** Polyphase lowpass filter (filter type 0); lowpass is a fraction of Nyquist. */
    private initFilter;
    encodeFlush(mp3buffer: Int8Array, mp3bufferPos: number, mp3buffer_size: number): number;
    encodeBuffer(buffer_l: ArrayLike<number>, buffer_r: ArrayLike<number>, nsamples: number, mp3buf: Int8Array, mp3bufPos: number, mp3buf_size: number): number;
    private calcNeeded;
    private fillBufferResample;
    private fillBuffer;
}
