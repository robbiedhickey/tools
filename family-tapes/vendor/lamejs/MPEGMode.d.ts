/** MPEG channel modes, as written in the frame header. */
declare const MPEGMode: {
    readonly STEREO: 0;
    readonly MONO: 3;
};
type MPEGMode = typeof MPEGMode[keyof typeof MPEGMode];
export default MPEGMode;
