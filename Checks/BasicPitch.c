/*
 * Saaj browser inference for the frozen Spotify Basic Pitch 0.4.0 graph.
 * Model copyright 2022 Spotify AB, Apache-2.0. See vendor/basic-pitch/LICENSE.txt.
 * BuildBasicPitch.py packs the same float32 tensors used by the iPhone release.
 * Fixed scratch memory, one 43,844-sample input at a time. No WASI or threads.
 */
#include "weights.h"

#define EXPORT(name) __attribute__((export_name(name)))
#define IMPORT(name) __attribute__((import_module("env"), import_name(name)))
#define INLINE __attribute__((always_inline)) static inline
enum { FRAMES = 172, BINS = 309, WIDTH = 264, KEYS = 88, SAMPLES = 43844 };
typedef float Vec __attribute__((vector_size(16), aligned(4), may_alias));
IMPORT("exp") float exp_f(float);
IMPORT("log") float log_f(float);

static float audio[SAMPLES], notes[FRAMES * KEYS], onsets[FRAMES * KEYS];
EXPORT("audio") float *input_ptr(void) { return audio; }
EXPORT("notes") float *notes_ptr(void) { return notes; }
EXPORT("onsets") float *onsets_ptr(void) { return onsets; }

INLINE Vec positive(Vec value) {
#ifdef __wasm_simd128__
    const Vec zero = {0};
    return __builtin_wasm_max_f32x4(value, zero);
#else
    return (Vec){value[0] > 0 ? value[0] : 0, value[1] > 0 ? value[1] : 0,
                 value[2] > 0 ? value[2] : 0, value[3] > 0 ? value[3] : 0};
#endif
}

INLINE float sum(Vec v) { return (v[0] + v[1]) + (v[2] + v[3]); }
INLINE float dot(const float *a, const float *b, int n) {
    Vec u = {0}, v = {0};
    for (int k = 0; k < n; k += 8) {
        u += *(const Vec *)(a+k) * *(const Vec *)(b+k);
        v += *(const Vec *)(a+k+4) * *(const Vec *)(b+k+4);
    }
    return sum(u+v);
}

// Recursive constant-Q transform. Octaves share the same 36 complex filters.
// Each octave halves the sample rate and hop, retaining exactly 172 frames.
static float cqt[FRAMES][BINS];
static void spectrum(void) {
    static float signal[SAMPLES+256];
    float *x = signal + 128;
    for (int i = 0; i < SAMPLES; i++) x[i] = audio[i];
    int n = SAMPLES;
    float lo = 1e10f, hi = -1e10f;
    for (int level = 0; level < 9; level++) {
        for (int i = 1; i <= 128; i++) {
            x[-i] = x[i];
            x[n-1+i] = x[n-1-i];
        }
        for (int t = 0; t < FRAMES; t++) {
            const float *frame = signal + t * (256 >> level);
            for (int k = 0; k < 36; k++) {
                int bin = BINS - 36 * (level + 1) + k;
                if (bin < 0) continue;
                float a = norm[bin] * dot(frame, real + k*256, 256);
                float b = norm[bin] * dot(frame, imag + k*256, 256);
                float z = log_f(a*a + b*b + 1e-10f) * 0x1.15f2cep+2f;
                if (z < lo) lo = z;
                if (z > hi) hi = z;
                cqt[t][bin] = z;
            }
        }
        if (level == 8) break;
        // Low-pass filtering has zero padding, unlike the reflected CQT input.
        for (int i = 1; i <= 127; i++) x[-i] = x[n-1+i] = 0;
        static float half[SAMPLES/2];
        n /= 2;
        for (int i = 0; i < n; i++) half[i] = dot(x + 2*i - 127, down, 256);
        for (int i = 0; i < n; i++) x[i] = half[i];
    }
    const float gain = gamma0[0] / __builtin_sqrtf(variance0[0] + 0.001f);
    const float scale = hi > lo ? 1 / (hi - lo) : 0;
    for (int t = 0; t < FRAMES; t++) for (int k = 0; k < BINS; k++)
        cqt[t][k] = ((cqt[t][k] - lo) * scale - mean0[0]) * gain + beta0[0];
}

static float stack[FRAMES * WIDTH * 8];
static float padded[(FRAMES + 6) * (KEYS + 2) * 33];

// NHWC "same" convolution. Only the post-stride footprint contributes to
// padding. The 5x5 and 7x7 keys heads each stride by three frequency bins.
INLINE int pad(const float *x, int width, int channels, int rows, int cols, int step) {
    const int left = (cols - step) / 2;
    const int pitch = (width + 2 * left) * channels;
    for (int i = 0; i < (FRAMES + rows-1) * pitch; i++) padded[i] = 0;
    for (int t = 0; t < FRAMES; t++) {
        float *dst = padded + (t + rows / 2) * pitch + left * channels;
        for (int i = 0; i < width * channels; i++) dst[i] = x[t*width*channels + i];
    }
    return pitch;
}

// Accumulate four neighbouring frequencies by eight output channels, so
// repeated reads of a large filter share the same vector of weights.
INLINE void relu(const float *x, int in, int out, int rows, int cols, int step,
                 const float *kernel, const float *bias, float *answer) {
    const int pitch = pad(x, WIDTH, in, rows, cols, step);
    for (int t = 0; t < FRAMES; t++) for (int f = 0; f < WIDTH/step; f += 4) {
        for (int o = 0; o < out; o += 8) {
            Vec a[4], b[4];
            for (int i = 0; i < 4; i++) {
                a[i] = *(const Vec *)(bias + o);
                b[i] = *(const Vec *)(bias + o + 4);
            }
            for (int row = 0; row < rows; row++) {
                const float *src = padded + (t + row) * pitch + f * step * in;
                const float *weights = kernel + row * cols * in * out + o;
                for (int k = 0; k < cols * in; k++) {
                    Vec u = *(const Vec *)(weights + k * out);
                    Vec v = *(const Vec *)(weights + k * out + 4);
                    #pragma clang loop unroll(full)
                    for (int i = 0; i < 4; i++) {
                        float value = src[k + i * step * in];
                        a[i] += u * value;
                        b[i] += v * value;
                    }
                }
            }
            for (int i = 0; i < 4; i++) {
                float *dst = answer + (t*WIDTH/step + f + i)*out + o;
                *(Vec *)dst = positive(a[i]);
                *(Vec *)(dst+4) = positive(b[i]);
            }
        }
    }
}

INLINE void sigmoid(const float *x, int width, int in, int rows, int cols,
                    const float *kernel, float bias, float *answer) {
    int pitch = pad(x, width, in, rows, cols, 1);
    for (int t = 0; t < FRAMES; t++) for (int f = 0; f < width; f++) {
        float value = bias;
        for (int r = 0; r < rows; r++) {
            const float *src = padded + (t+r) * pitch + f*in;
            const float *w = kernel + r * cols * in;
            const int end = cols * in / 8 * 8;
            value += dot(src, w, end);
            for (int i = end; i < cols * in; i++) value += src[i] * w[i];
        }
        answer[t*width + f] = 1 / (1 + exp_f(-value));
    }
}

EXPORT("predict") void predict(void) {
    spectrum();
    static const int harmonic[] = {-36, 0, 36, 57, 72, 84, 93, 101};
    for (int t = 0; t < FRAMES; t++) for (int f = 0; f < WIDTH; f++) {
        for (int k = 0; k < 8; k++) {
            int bin = f + harmonic[k];
            stack[(t*WIDTH+f)*8+k] = (bin >= 0 && bin < BINS) ? cqt[t][bin] : 0;
        }
    }
    static float hidden[FRAMES * KEYS * 32], contour[FRAMES * WIDTH];
    relu(stack, 8, 8, 3, 39, 1, contour1, contour1b, hidden);
    sigmoid(hidden, WIDTH, 8, 5, 5, contour2, contour2b[0], contour);
    relu(contour, 1, 32, 7, 7, 3, note1, note1b, hidden);
    sigmoid(hidden, KEYS, 32, 7, 3, note2, note2b[0], notes);
    relu(stack, 8, 32, 5, 5, 3, onset1, onset1b, hidden);
    static float combined[FRAMES * KEYS * 33];
    for (int i = 0; i < FRAMES * KEYS; i++) {
        combined[i*33] = notes[i];
        for (int j = 0; j < 32; j++) combined[i*33 + 1+j] = hidden[i*32 + j];
    }
    sigmoid(combined, KEYS, 33, 3, 3, onset2, onset2b[0], onsets);
}
