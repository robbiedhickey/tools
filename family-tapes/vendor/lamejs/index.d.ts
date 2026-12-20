/**
 * CBR MP3 encoder for 16-bit PCM.
 *
 * ```ts
 * const enc = new Mp3Encoder(2, 44100, 128);
 * const chunks = [enc.encodeBuffer(left, right), enc.flush()];
 * ```
 */
export declare class Mp3Encoder {
    #private;
    /**
     * @param channels 1 (mono) or 2 (stereo)
     * @param sampleRate input sample rate in Hz; non-MPEG rates are resampled
     * @param kbps bitrate; rounded to the nearest legal MPEG bitrate
     */
    constructor(channels: 1 | 2, sampleRate: number, kbps: number);
    /**
     * Encodes a chunk of samples. `right` is required for stereo and ignored for mono.
     * Returns the MP3 bytes produced so far (often empty for small chunks).
     */
    encodeBuffer(left: Int16Array, right?: Int16Array): Int8Array;
    /** Encodes the buffered samples and returns the last MP3 bytes. */
    flush(): Int8Array;
}
export { WavHeader } from './WavHeader.js';
