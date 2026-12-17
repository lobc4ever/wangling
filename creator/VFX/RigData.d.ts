export declare const JOINTS: readonly string[];
export declare const SITES: Float32Array<ArrayBuffer>;
export declare const PROFILE: number[][];
export declare const TURNS: number[];
export declare const SHOTS: {
    readonly Intro: readonly [{
        readonly type: "arrival";
        readonly start: 8;
        readonly peak: 22;
        readonly end: 83;
    }];
    readonly Sweep_P1: readonly [{
        readonly type: "sweep";
        readonly start: 5;
        readonly peak: 72;
        readonly end: 99;
    }];
    readonly TwinLine_P1: readonly [{
        readonly type: "line";
        readonly start: 0;
        readonly peak: 60;
        readonly end: 89;
        readonly side: "L";
        readonly x: 1.31;
        readonly z: readonly [-1, 3.6];
    }, {
        readonly type: "line";
        readonly start: 0;
        readonly peak: 87;
        readonly end: 116;
        readonly side: "R";
        readonly x: -1.31;
        readonly z: readonly [-1, 3.6];
    }];
    readonly Hit_P1: readonly [{
        readonly type: "chips";
        readonly start: 0;
        readonly peak: 5;
        readonly end: 25;
    }];
    readonly PhaseShift_Unfurl: readonly [{
        readonly type: "wings";
        readonly start: 1;
        readonly peak: 32;
        readonly end: 60;
    }];
    readonly Combo_P2: readonly [{
        readonly type: "vortex";
        readonly start: 9;
        readonly peak: 35;
        readonly end: 63;
    }, {
        readonly type: "sweep";
        readonly start: 5;
        readonly peak: 72;
        readonly end: 99;
    }, {
        readonly type: "line";
        readonly start: 72;
        readonly peak: 132;
        readonly end: 161;
        readonly side: "L";
        readonly x: 1.31;
        readonly z: readonly [-1, 3.6];
    }, {
        readonly type: "line";
        readonly start: 72;
        readonly peak: 159;
        readonly end: 188;
        readonly side: "R";
        readonly x: -1.31;
        readonly z: readonly [-1, 3.6];
    }];
    readonly Hit_P2: readonly [{
        readonly type: "chips";
        readonly start: 0;
        readonly peak: 5;
        readonly end: 25;
    }];
    readonly Death: readonly [{
        readonly type: "disperse";
        readonly start: 1;
        readonly peak: 73;
        readonly end: 106;
    }];
};
export declare const TRACKS: Record<string, string>;
