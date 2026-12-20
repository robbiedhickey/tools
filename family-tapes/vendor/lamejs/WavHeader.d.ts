/** Minimal RIFF/WAVE (PCM) header reader. */
export declare class WavHeader {
    dataOffset: number;
    dataLen: number;
    channels: number;
    sampleRate: number;
    /** Returns undefined if the buffer is not a RIFF/WAVE file. */
    static readHeader(dataView: DataView): WavHeader | undefined;
}
