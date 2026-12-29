// Vite and the offline build set this only when the local MP3 bank is present.
// The private Creator import writes the equivalent literal in its own copy.
declare const __YANJIN_AUDIO__: boolean;
export const recordings: boolean = typeof __YANJIN_AUDIO__ !== 'undefined' && __YANJIN_AUDIO__;
