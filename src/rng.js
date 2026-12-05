/**
 * CPython random.Random 的等价实现（MT19937）。
 * 插件用 random.Random(seed) + rng.choice 决定随机字段的取值，
 * 这里必须逐位一致，否则同种子出不同词。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});

  const N = 624;
  const M = 397;
  const MATRIX_A = 0x9908b0df;
  const UPPER = 0x80000000;
  const LOWER = 0x7fffffff;

  function f1(x) {
    return Math.imul((x ^ (x >>> 30)) >>> 0, 1664525) >>> 0;
  }

  function f2(x) {
    return Math.imul((x ^ (x >>> 30)) >>> 0, 1566083941) >>> 0;
  }

  function initGenrand(s) {
    const mt = new Uint32Array(N);
    mt[0] = s >>> 0;
    for (let i = 1; i < N; i++) {
      const prev = mt[i - 1];
      mt[i] = (Math.imul(1812433253, (prev ^ (prev >>> 30)) >>> 0) + i) >>> 0;
    }
    return mt;
  }

  /** CPython random_seed()：绝对值按小端切成 32 位字，至少一个字。 */
  function keyWords(seed) {
    let value;
    if (typeof seed === "bigint") {
      value = seed < 0n ? -seed : seed;
    } else if (typeof seed === "string") {
      value = seed.trim() ? BigInt(seed.trim()) : 0n;
    } else {
      value = BigInt(Math.trunc(Number(seed)) || 0);
    }
    const words = [];
    do {
      words.push(Number(value & 0xffffffffn));
      value >>= 32n;
    } while (value > 0n);
    return words;
  }

  function initByArray(key) {
    const mt = initGenrand(19650218);
    let i = 1;
    let j = 0;
    const count = Math.max(N, key.length);
    for (let k = count; k > 0; k--) {
      mt[i] = ((mt[i] ^ f1(mt[i - 1])) + key[j] + j) >>> 0;
      i += 1;
      j += 1;
      if (i >= N) {
        mt[0] = mt[N - 1];
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k--) {
      mt[i] = ((mt[i] ^ f2(mt[i - 1])) - i) >>> 0;
      i += 1;
      if (i >= N) {
        mt[0] = mt[N - 1];
        i = 1;
      }
    }
    mt[0] = 0x80000000;
    return mt;
  }

  class PyRandom {
    constructor(seed) {
      this.mt = initByArray(keyWords(seed));
      this.index = N;
    }

    genrand() {
      const mt = this.mt;
      if (this.index >= N) {
        for (let kk = 0; kk < N - M; kk++) {
          const y = (mt[kk] & UPPER) | (mt[kk + 1] & LOWER);
          mt[kk] = (mt[kk + M] ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0;
        }
        for (let kk = N - M; kk < N - 1; kk++) {
          const y = (mt[kk] & UPPER) | (mt[kk + 1] & LOWER);
          mt[kk] = (mt[kk + M - N] ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0;
        }
        const y = (mt[N - 1] & UPPER) | (mt[0] & LOWER);
        mt[N - 1] = (mt[M - 1] ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0;
        this.index = 0;
      }
      let y = mt[this.index];
      this.index += 1;
      y ^= y >>> 11;
      y ^= (y << 7) & 0x9d2c5680;
      y ^= (y << 15) & 0xefc60000;
      y ^= y >>> 18;
      return y >>> 0;
    }

    /** CPython getrandbits(k)：k>32 时按字从低位往高位填，最后一个字只取剩余位数。 */
    getrandbits(k) {
      if (k <= 0) return 0;
      if (k <= 32) return this.genrand() >>> (32 - k);
      const words = Math.floor((k - 1) / 32) + 1;
      let value = 0n;
      let remaining = k;
      for (let i = 0; i < words; i++, remaining -= 32) {
        const r = BigInt(this.genrand());
        const word = remaining >= 32 ? r : r >> BigInt(32 - remaining);
        value |= word << BigInt(32 * i);
      }
      return value;
    }

    /** CPython 的 _randbelow(n)：取 k = n.bit_length() 位，够则重抽。 */
    randbelow(n) {
      if (!n) return 0;
      const k = 32 - Math.clz32(n);
      let r = this.getrandbits(k);
      while (r >= n) r = this.getrandbits(k);
      return r;
    }

    choice(seq) {
      return seq[this.randbelow(seq.length)];
    }
  }

  ZH.rng = (seed) => new PyRandom(seed);
  ZH.PyRandom = PyRandom;
})(typeof globalThis !== "undefined" ? globalThis : this);
