/**
 * 麥克風獨立音訊執行緒 AudioWorkletProcessor
 * 負責：RMS/Peak 爆音偵測 (-0.1 dBFS)、自適應 MPM 音高演算法（增修 5.5）與無損 Float32 PCM 採集。
 */
class MicProcessorWorklet extends AudioWorkletProcessor {
    constructor() {
        super();
        // 增修 5.5：依 sampleRate 自適應約 42ms 視窗
        this.mpmWindowSize = sampleRate <= 48000 ? 2048 : 4096;
        this.ringBuffer = new Float32Array(this.mpmWindowSize);
        this.ringWriteIdx = 0;
        this.ringFilled = 0;

        this.rmsAccumSq = 0;
        this.peakHold = 0;
        this.rmsCount = 0;
        this.rmsWindow = 1024;

        // 節流 MPM 與遙測回傳 (~32Hz)，保護高取樣率環境不卡頓
        this.pitchInterval = Math.max(1024, Math.round(sampleRate / 32));
        this.pitchSampleCounter = 0;
        this.lastRmsDb = -80;
        this.lastIsClipping = false;

        this.isRecording = false;
        this.pcmChunkSize = 2048;
        this.pcmChunk = new Float32Array(this.pcmChunkSize);
        this.pcmChunkIdx = 0;

        this.port.onmessage = (e) => {
            const msg = e.data;
            if (!msg) return;
            if (msg.type === 'setRecording') {
                if (msg.value && !this.isRecording) {
                    this.pcmChunkIdx = 0;
                    this.isRecording = true;
                } else if (!msg.value && this.isRecording) {
                    if (this.pcmChunkIdx > 0) {
                        const tail = this.pcmChunk.slice(0, this.pcmChunkIdx);
                        this.port.postMessage({ type: 'pcm', buffer: tail.buffer }, [tail.buffer]);
                        this.pcmChunkIdx = 0;
                    }
                    this.isRecording = false;
                }
            }
        };
    }

    process(inputs) {
        const input = inputs[0];
        if (!input || input.length === 0 || !input[0]) return true;
        const channel = input[0];

        for (let i = 0; i < channel.length; i++) {
            const s = channel[i];
            const absS = s < 0 ? -s : s;

            // 1. 環形緩衝區
            this.ringBuffer[this.ringWriteIdx] = s;
            this.ringWriteIdx = (this.ringWriteIdx + 1) % this.mpmWindowSize;
            if (this.ringFilled < this.mpmWindowSize) this.ringFilled++;

            // 2. RMS & Peak (每 1024 samples)
            this.rmsAccumSq += s * s;
            if (absS > this.peakHold) this.peakHold = absS;
            this.rmsCount++;

            if (this.rmsCount >= this.rmsWindow) {
                const rms = Math.sqrt(this.rmsAccumSq / this.rmsCount);
                this.lastRmsDb = rms > 1e-8 ? 20 * Math.log10(rms) : -80;
                this.lastIsClipping = this.peakHold >= 0.988; // 約 -0.1 dBFS
                this.rmsAccumSq = 0;
                this.peakHold = 0;
                this.rmsCount = 0;
            }

            // 3. 錄音 PCM 收集
            if (this.isRecording) {
                this.pcmChunk[this.pcmChunkIdx++] = s;
                if (this.pcmChunkIdx >= this.pcmChunkSize) {
                    const out = this.pcmChunk;
                    this.port.postMessage({ type: 'pcm', buffer: out.buffer }, [out.buffer]);
                    this.pcmChunk = new Float32Array(this.pcmChunkSize);
                    this.pcmChunkIdx = 0;
                }
            }
        }

        // 4. 節流計算 MPM 與回報遙測
        this.pitchSampleCounter += channel.length;
        if (this.pitchSampleCounter >= this.pitchInterval) {
            this.pitchSampleCounter = 0;
            let detectedHz = 0;
            if (this.ringFilled >= this.mpmWindowSize && this.lastRmsDb > -50.0) {
                detectedHz = this.computeMpmPitch();
            }
            this.port.postMessage({
                type: 'telemetry',
                rmsDb: this.lastRmsDb,
                isClipping: this.lastIsClipping,
                detectedHz
            });
            this.lastIsClipping = false;
        }

        return true;
    }

    computeMpmPitch() {
        const N = this.mpmWindowSize;
        const buf = new Float32Array(N);
        let idx = this.ringWriteIdx;
        for (let i = 0; i < N; i++) {
            buf[i] = this.ringBuffer[idx];
            idx++;
            if (idx >= N) idx = 0;
        }

        // 去除直流偏移
        let mean = 0;
        for (let i = 0; i < N; i++) mean += buf[i];
        mean /= N;
        for (let i = 0; i < N; i++) buf[i] -= mean;

        // 人聲範圍約 55 Hz ~ 1400 Hz
        const minLag = Math.max(4, Math.floor(sampleRate / 1400));
        const maxLag = Math.min(Math.floor(N * 0.55), Math.floor(sampleRate / 55));
        if (maxLag <= minLag + 2) return 0;

        const nsdf = new Float32Array(maxLag + 1);
        for (let tau = minLag; tau <= maxLag; tau++) {
            let acf = 0;
            let m = 0;
            const limit = N - tau;
            for (let i = 0; i < limit; i++) {
                const a = buf[i];
                const b = buf[i + tau];
                acf += a * b;
                m += a * a + b * b;
            }
            nsdf[tau] = m > 1e-9 ? (2.0 * acf) / m : 0;
        }

        // 增修 5.5：標準 MPM 峰選規則——蒐集每個正值波峰，找最高峰 nMax >= 0.80，取第一個 >= 0.93 * nMax
        const peaks = [];
        let inPositive = false;
        let curMaxTau = -1;
        let curMaxVal = -1;

        for (let tau = minLag; tau <= maxLag; tau++) {
            const v = nsdf[tau];
            if (v > 0) {
                if (!inPositive) {
                    inPositive = true;
                    curMaxTau = tau;
                    curMaxVal = v;
                } else if (v > curMaxVal) {
                    curMaxTau = tau;
                    curMaxVal = v;
                }
            } else if (inPositive) {
                if (curMaxTau > minLag && curMaxTau < maxLag) {
                    peaks.push({ tau: curMaxTau, val: curMaxVal });
                }
                inPositive = false;
            }
        }
        if (inPositive && curMaxTau > minLag && curMaxTau < maxLag) {
            peaks.push({ tau: curMaxTau, val: curMaxVal });
        }

        if (peaks.length === 0) return 0;

        let nMax = 0;
        for (let i = 0; i < peaks.length; i++) {
            if (peaks[i].val > nMax) nMax = peaks[i].val;
        }
        if (nMax < 0.80) return 0;

        const threshold = 0.93 * nMax;
        let chosenTau = -1;
        for (let i = 0; i < peaks.length; i++) {
            if (peaks[i].val >= threshold) {
                chosenTau = peaks[i].tau;
                break;
            }
        }
        if (chosenTau <= 0) return 0;

        // 拋物線內插求精確亞取樣週期
        const y1 = nsdf[chosenTau - 1];
        const y2 = nsdf[chosenTau];
        const y3 = nsdf[chosenTau + 1];
        const denom = 2 * (y1 - 2 * y2 + y3);
        let shift = 0;
        if (Math.abs(denom) > 1e-9) {
            shift = (y1 - y3) / denom;
            if (shift > 1) shift = 1;
            else if (shift < -1) shift = -1;
        }

        const refinedTau = chosenTau + shift;
        return refinedTau > 0 ? sampleRate / refinedTau : 0;
    }
}

registerProcessor('mic-processor-worklet', MicProcessorWorklet);
