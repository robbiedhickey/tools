import type LameInternalFlags from './LameInternalFlags.js';
export default class FFT {
    private readonly window;
    private readonly window_s;
    private readonly costab;
    private fht;
    private readonly rv_tbl;
    fft_short(_gfc: LameInternalFlags, x_real: Float32Array[], chn: number, buffer: ArrayLike<number>[], bufPos: number): void;
    fft_long(_gfc: LameInternalFlags, y: Float32Array, chn: number, buffer: ArrayLike<number>[], bufPos: number): void;
    init_fft(_gfc: LameInternalFlags): void;
}
